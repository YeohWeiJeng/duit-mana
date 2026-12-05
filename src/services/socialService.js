/**
 * Social module service (Member 2).
 * All functions talk to Supabase through the shared client and return
 * `{ data, error }` so pages can render their own loading/error states.
 *
 * Step 1: read-only friends list.
 * Step 2: friend requests (fetch, search users, send, accept/decline, cancel).
 *
 * RLS notes (supabase/migrations/003_friends.sql):
 * - friend_requests rows are readable only by the sender and the receiver.
 * - only the RECEIVER may update a request's status (accept/decline);
 *   the DB trigger `handle_friend_accept` inserts both `friends` rows on accept.
 * - only the SENDER may delete a still-pending request (cancel).
 */

import { supabase } from '../lib/supabaseClient'

/** shared lookup: profile info for a list of user ids (Map by id) */
async function getProfilesByIds(ids) {
  if (ids.length === 0) return { data: new Map(), error: null }
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, avatar_url')
    .in('id', ids)
  if (error) return { data: null, error }
  return { data: new Map(data.map((p) => [p.id, p])), error: null }
}

/**
 * Fetch the accepted friends of `userId`, joined with profile info.
 * @returns rows shaped { friend_id, full_name, avatar_url }
 */
export async function getFriends(userId) {
  if (!userId) return { data: null, error: { message: 'userId is required' } }

  const { data: friendRows, error } = await supabase
    .from('friends')
    .select('friend_id, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })

  if (error) return { data: null, error }
  if (friendRows.length === 0) return { data: [], error: null }

  const { data: byId, error: profileErr } = await getProfilesByIds(
    friendRows.map((r) => r.friend_id)
  )
  if (profileErr) return { data: null, error: profileErr }

  const data = friendRows.map((r) => ({
    friend_id: r.friend_id,
    full_name: byId.get(r.friend_id)?.full_name ?? 'Duit Mana? user',
    avatar_url: byId.get(r.friend_id)?.avatar_url ?? null,
  }))
  return { data, error: null }
}

/**
 * Fetch the user's pending friend requests, split into incoming and
 * outgoing, each enriched with the OTHER user's profile.
 *
 * @returns { incoming: [...], outgoing: [...] } where each row is
 *   { id, from_user, to_user, created_at, user_id, full_name, avatar_url }
 *   (`user_id` = the other user, handy for "Add" buttons and duplicates).
 */
export async function getFriendRequests(userId) {
  if (!userId) return { data: null, error: { message: 'userId is required' } }

  const { data: rows, error } = await supabase
    .from('friend_requests')
    .select('id, from_user, to_user, created_at')
    .eq('status', 'pending')
    .or(`from_user.eq.${userId},to_user.eq.${userId}`)
    .order('created_at', { ascending: true })

  if (error) return { data: null, error }

  const incoming = rows.filter((r) => r.to_user === userId)
  const outgoing = rows.filter((r) => r.from_user === userId)

  const { data: byId, error: profileErr } = await getProfilesByIds([
    ...new Set([...incoming.map((r) => r.from_user), ...outgoing.map((r) => r.to_user)]),
  ])
  if (profileErr) return { data: null, error: profileErr }

  const decorate = (r, otherUserId) => {
    const profile = byId.get(otherUserId)
    return {
      id: r.id,
      from_user: r.from_user,
      to_user: r.to_user,
      created_at: r.created_at,
      user_id: otherUserId,
      full_name: profile?.full_name ?? 'Duit Mana? user',
      avatar_url: profile?.avatar_url ?? null,
    }
  }

  return {
    data: {
      incoming: incoming.map((r) => decorate(r, r.from_user)),
      outgoing: outgoing.map((r) => decorate(r, r.to_user)),
    },
    error: null,
  }
}

/**
 * Search user profiles by name (case-insensitive), excluding the
 * current user. RLS lets any authenticated user read all profiles.
 */
export async function searchUsers(query, currentUserId) {
  const trimmed = query.trim()
  if (!trimmed) return { data: [], error: null }

  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, avatar_url')
    .ilike('full_name', `%${trimmed}%`)
    .neq('id', currentUserId)
    .order('full_name')
    .limit(20)

  return { data, error }
}

/**
 * Send a friend request from `currentUserId` to `targetUserId`.
 * Returns a friendly `error` for the "already handled" cases instead of
 * raw Postgres messages:
 * - duplicate pending request (either direction)  → 23505
 * - already friends (trigger's unique index)      → 23505 (from friends)
 * - sending to yourself                            → 23514 (check constraint)
 */
export async function sendFriendRequest(currentUserId, targetUserId) {
  const { error } = await supabase
    .from('friend_requests')
    .insert({ from_user: currentUserId, to_user: targetUserId })

  if (error) {
    if (error.code === '23505') {
      return {
        error: {
          code: '23505',
          message: 'A friend request already exists between you two, or you are already friends.',
        },
      }
    }
    if (error.code === '23514') {
      return { error: { code: '23514', message: 'You cannot add yourself as a friend.' } }
    }
    return { error }
  }
  return { data: null, error: null }
}

/**
 * Accept or decline an incoming request. Only the receiver can update
 * (RLS); accepting fires the `handle_friend_accept` trigger, which
 * inserts both `friends` rows (a→b and b→a) automatically.
 */
export async function respondToFriendRequest(requestId, status) {
  const { data, error } = await supabase
    .from('friend_requests')
    .update({ status, responded_at: new Date().toISOString() })
    .eq('id', requestId)
    .eq('status', 'pending')
    .select()

  if (error) return { data: null, error }
  // RLS filtered the row out — not the receiver, or no longer pending
  if (!data || data.length === 0) {
    return {
      data: null,
      error: { message: 'Request not found or you are not allowed to respond to it.' },
    }
  }
  return { data: data[0], error: null }
}

/**
 * Cancel (delete) an outgoing pending request. RLS only allows the
 * sender to delete while status is still 'pending'.
 */
export async function cancelFriendRequest(requestId) {
  const { data, error } = await supabase
    .from('friend_requests')
    .delete()
    .eq('id', requestId)
    .eq('status', 'pending')
    .select()

  if (error) return { data: null, error }
  if (!data || data.length === 0) {
    return {
      data: null,
      error: { message: 'Request not found or you are no longer allowed to cancel it.' },
    }
  }
  return { data: data[0], error: null }
}

/**
 * Remove a friend (unfriend). Calls the `remove_friend` RPC from
 * migration 008: a SECURITY DEFINER function that deletes BOTH
 * friendship rows (yours and theirs) plus leftover friend_requests
 * between the pair, so re-requesting later works. RLS would only let
 * us delete our own row, which is why an RPC is needed.
 */
export async function removeFriend(friendId) {
  const { data, error } = await supabase.rpc('remove_friend', {
    target_friend_id: friendId,
  })
  return { data, error }
}
