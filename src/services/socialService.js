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
import { compressImage, COMPRESSION_PRESETS } from '../utils/compressImage'
import {
  getSignedUrl,
  warmSignedUrls,
  invalidateSignedUrl,
} from '../utils/signedUrlCache'

const AVATAR_BUCKET = 'avatars'
const POST_IMAGE_BUCKET = 'post-images'

/** shared lookup: profile info for a list of user ids (Map by id) */
async function getProfilesByIds(ids) {
  if (ids.length === 0) return { data: new Map(), error: null }
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, avatar_url')
    .in('id', ids)
  if (error) return { data: null, error }
  const profiles = data ?? []

  // Resolve avatar storage paths into usable signed URLs (batched)
  const paths = profiles
    .map((p) => p.avatar_url)
    .filter((p) => p && !isExternalUrl(p))
  const signedByPath = await resolveAvatarUrls(paths)
  for (const p of profiles) {
    if (p.avatar_url && !isExternalUrl(p.avatar_url)) {
      p.avatar_url = signedByPath.get(p.avatar_url) ?? null
    }
  }

  return { data: new Map(profiles.map((p) => [p.id, p])), error: null }
}

/** True when the value is already a usable URL (not a storage path). */
function isExternalUrl(value) {
  if (!value || typeof value !== 'string') return false
  return (
    value.startsWith('http://') ||
    value.startsWith('https://') ||
    value.startsWith('blob:') ||
    value.startsWith('data:') ||
    value.startsWith('/')
  )
}

/**
 * Batch-resolves avatar storage paths into signed URLs.
 * Returns a Map { path -> signedUrl } (null value when unavailable).
 */
async function resolveAvatarUrls(paths) {
  const unique = [...new Set(paths.filter(Boolean))]
  if (unique.length === 0) return new Map()
  // Batch-sign into the shared cache in one createSignedUrls call.
  return warmSignedUrls(AVATAR_BUCKET, unique, async (missing) => {
    const { data, error } = await supabase.storage
      .from(AVATAR_BUCKET)
      .createSignedUrls(missing, 60 * 60)
    const map = new Map()
    if (!error) {
      for (const item of data ?? []) map.set(item.path, item.signedUrl ?? null)
    }
    return map
  })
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
    .select('id, from_user, to_user, status, created_at')
    .or(`from_user.eq.${userId},to_user.eq.${userId}`)
    .order('created_at', { ascending: true })

  if (error) return { data: null, error }

  const incoming = rows.filter((r) => r.to_user === userId && r.status === 'pending')
  const outgoing = rows.filter((r) => r.from_user === userId && r.status === 'pending')

  // Declined outgoing requests (for the Rejected + Re-request flow):
  // dedupe by target user keeping only the LATEST declined row, and drop
  // anyone who is already a friend or has a newer pending request.
  const declinedRaw = rows.filter((r) => r.from_user === userId && r.status === 'declined')
  const latestDeclinedByUser = new Map()
  for (const r of declinedRaw) {
    const existing = latestDeclinedByUser.get(r.to_user)
    if (!existing || new Date(r.created_at) > new Date(existing.created_at)) {
      latestDeclinedByUser.set(r.to_user, r)
    }
  }
  const outgoingUserIds = new Set(outgoing.map((r) => r.to_user))
  const declined = [...latestDeclinedByUser.values()].filter(
    (r) => !outgoingUserIds.has(r.to_user)
  )

  const { data: byId, error: profileErr } = await getProfilesByIds([
    ...new Set([
      ...incoming.map((r) => r.from_user),
      ...outgoing.map((r) => r.to_user),
      ...declined.map((r) => r.to_user),
    ]),
  ])
  if (profileErr) return { data: null, error: profileErr }

  const decorate = (r, otherUserId, status = 'pending') => {
    const profile = byId.get(otherUserId)
    return {
      id: r.id,
      from_user: r.from_user,
      to_user: r.to_user,
      status,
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
      declined: declined.map((r) => decorate(r, r.to_user, 'declined')),
    },
    error: null,
  }
}

/**
 * Search user profiles by name (case-insensitive), excluding the
 * current user. RLS lets any authenticated user read all profiles.
 */
export async function searchUsers(query, currentUserId) {
  const trimmed = (query ?? '').trim()
  if (!trimmed) return { data: [], error: null }

  try {
    let req = supabase
      .from('profiles')
      .select('id, full_name, avatar_url')
      .ilike('full_name', `%${trimmed}%`)
    if (currentUserId) req = req.neq('id', currentUserId)

    const { data: profiles, error } = await req.order('full_name').limit(20)
    if (error) return { data: null, error }

    // Resolve avatar storage paths into signed URLs (batched); fall back
    // gracefully to initials if Storage signing fails.
    let signedByPath = new Map()
    try {
      const paths = (profiles ?? [])
        .map((p) => p.avatar_url)
        .filter((p) => p && !isExternalUrl(p))
      signedByPath = await resolveAvatarUrls(paths)
    } catch {
      signedByPath = new Map()
    }

    const data = (profiles ?? []).map((p) => ({
      ...p,
      avatar_url: isExternalUrl(p.avatar_url)
        ? p.avatar_url
        : (p.avatar_url ? (signedByPath.get(p.avatar_url) ?? null) : null),
    }))

    return { data, error: null }
  } catch (err) {
    return {
      data: null,
      error: { message: err?.message || 'Could not search users right now.' },
    }
  }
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
  if (!currentUserId || !targetUserId) {
    return { error: { message: 'Missing user information — please refresh and try again.' } }
  }

  // Pre-checks (the DB unique index only covers PENDING requests, so an
  // already-accepted pair would otherwise be re-insertable):
  // 1. Already friends?
  const { data: existingFriend } = await supabase
    .from('friends')
    .select('id')
    .eq('user_id', currentUserId)
    .eq('friend_id', targetUserId)
    .maybeSingle()
  if (existingFriend) {
    return { error: { code: 'ALREADY_FRIENDS', message: 'You are already friends with this user.' } }
  }

  // 2. Pending request in EITHER direction?
  const { data: pending, error: pendingErr } = await supabase
    .from('friend_requests')
    .select('id, from_user, to_user')
    .eq('status', 'pending')
    .or(`from_user.eq.${currentUserId},to_user.eq.${currentUserId}`)
  if (pendingErr) return { error: pendingErr }
  const hasPending = pending?.some(
    (r) =>
      (r.from_user === currentUserId && r.to_user === targetUserId) ||
      (r.from_user === targetUserId && r.to_user === currentUserId)
  )
  if (hasPending) {
    return {
      error: {
        code: 'ALREADY_PENDING',
        message: 'A friend request between you two is already pending.',
      },
    }
  }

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

  // Return the REAL request row so the UI never needs a placeholder id
  // (a fake id breaks the cancel call with "invalid input syntax for
  // type uuid").
  const { data: rows, error: fetchErr } = await supabase
    .from('friend_requests')
    .select('id, from_user, to_user, created_at')
    .eq('from_user', currentUserId)
    .eq('to_user', targetUserId)
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
    .limit(1)
  if (fetchErr || !rows || rows.length === 0) {
    // The insert succeeded; a stale read is not a user-facing failure.
    return { data: { id: null, from_user: currentUserId, to_user: targetUserId }, error: null }
  }
  return { data: rows[0], error: null }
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
  // Guard: a placeholder id (e.g. "pending-…") isn't a UUID and makes
  // PostgREST fail with "Invalid input syntax for type uuid".
  if (!requestId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) {
    return {
      data: null,
      error: { message: 'This request is still syncing — refresh the page and try again.' },
    }
  }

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

/**
 * Fetch the social feed for `userId`: own posts + friends' posts,
 * newest first, enriched with author profile and (when RLS allows it)
 * the linked transaction.
 *
 * RLS findings that shape this query:
 * - posts: readable by the author and their friends (006).
 * - transactions: OWNER-ONLY (002, `auth.uid() = user_id`). A friend's
 *   linked transaction row is filtered out, so `amount` comes back
 *   null for friends even when `hide_amount` is false. We use a `!left`
 *   (left) join so those posts stay in the feed instead of vanishing.
 * - hide_amount: the amount is deliberately dropped from the returned
 *   display object so no client code can accidentally show it.
 *
 * @returns rows shaped like the old mock posts:
 *   { id, author_id, author_name, avatar_url, content, transaction_id,
 *     hide_amount, amount|null, like_count, comment_count, created_at }
 */
export async function getFeedPosts(userId) {
  if (!userId) return { data: null, error: { message: 'userId is required' } }

  // Step 1: the feed audience = the user + their friends. PostgREST's
  // `.in.(...)` filter takes literal UUID lists (subqueries are not
  // supported there), so we fetch the friend ids first.
  const { data: friendRows, error: friendErr } = await supabase
    .from('friends')
    .select('friend_id')
    .eq('user_id', userId)
  if (friendErr) return { data: null, error: friendErr }

  const authorIds = [userId, ...friendRows.map((r) => r.friend_id)]

  // Step 2: posts by those authors, newest first. `!left` keeps posts
  // whose linked transaction is filtered away by RLS (friends') instead
  // of dropping them from the feed. Uses the shared POST_SELECT constant
  // so the feed's column list can never drift from createPost/updatePost
  // (an inline copy once missed image_url and photos silently vanished).
  const { data: rows, error } = await supabase
    .from('posts')
    .select(POST_SELECT)
    .in('author_id', authorIds)
    .order('created_at', { ascending: false })
    .limit(50)

  if (error) return { data: null, error }

  // Two-step profile lookup (no FK from posts to profiles).
  const postAuthorIds = [...new Set(rows.map((r) => r.author_id))]
  const { data: byId, error: profileErr } = await getProfilesByIds(postAuthorIds)
  if (profileErr) return { data: null, error: profileErr }

  // Which of these posts has the user already liked?
  const { data: likedIds, error: likeErr } = await getLikedPostIds(
    userId,
    rows.map((r) => r.id)
  )
  if (likeErr) return { data: null, error: likeErr }

  const data = rows.map((r) => toDisplayPost(r, byId, likedIds))

  // Warm the post-photo signed-URL cache in one batch call so gallery
  // images and the lightbox render from cache instead of N round-trips.
  const photoPaths = rows.flatMap((r) => (r.photos ?? []).map((ph) => ph.storage_path ?? ph))
  if (photoPaths.length > 0) {
    warmPostPhotoUrls(photoPaths).catch(() => {})
  }

  return { data, error: null }
}

/**
 * Toggle the user's like on a post. `like_count` on posts is maintained
 * by the 006 triggers — we never touch it from JavaScript.
 *
 * Passing the CURRENT state (`currentlyLiked`) picks insert vs delete.
 * A duplicate-like race (two tabs, double fire) lands on the unique
 * index (23505) and is treated as success, not an error.
 */
export async function togglePostLike(postId, userId, currentlyLiked) {
  if (currentlyLiked) {
    const { error } = await supabase
      .from('post_likes')
      .delete()
      .eq('post_id', postId)
      .eq('user_id', userId)
    if (error) return { data: null, error }
    // 0 rows deleted = someone else (or a stale UI) already unliked it;
    // the end state matches what the user asked for, so it's fine.
    return { data: true, error: null }
  }

  const { error } = await supabase
    .from('post_likes')
    .insert({ post_id: postId, user_id: userId })
  if (error) {
    // Duplicate insert lost the race — the like exists; count already
    // incremented by the other request's trigger. Treat as success.
    if (error.code === '23505') return { data: true, error: null }
    return { data: null, error }
  }
  return { data: true, error: null }
}

/**
 * Fetch a post's comments, oldest first (conversation order), enriched
 * with commenter profiles via the two-step lookup. RLS on post_comments
 * only shows comments on posts the caller can already read.
 * @returns rows shaped { id, user_id, content, author_name, avatar_url, created_at }
 */
export async function getPostComments(postId) {
  if (!postId) return { data: null, error: { message: 'postId is required' } }

  const { data: rows, error } = await supabase
    .from('post_comments')
    .select('id, post_id, user_id, content, created_at')
    .eq('post_id', postId)
    .order('created_at', { ascending: true })

  if (error) return { data: null, error }
  if (rows.length === 0) return { data: [], error: null }

  const { data: byId, error: profileErr } = await getProfilesByIds(
    [...new Set(rows.map((r) => r.user_id))]
  )
  if (profileErr) return { data: null, error: profileErr }

  const data = rows.map((r) => ({
    id: r.id,
    post_id: r.post_id,
    user_id: r.user_id,
    content: r.content,
    author_name: byId.get(r.user_id)?.full_name ?? 'Duit Mana? user',
    avatar_url: byId.get(r.user_id)?.avatar_url ?? null,
    created_at: r.created_at,
  }))
  return { data, error: null }
}

/**
 * Add a comment. `posts.comment_count` is maintained by the 006 trigger
 * — never touched from JavaScript.
 * @returns the new comment shaped like getPostComments rows.
 */
export async function addPostComment(postId, userId, content) {
  const trimmed = (content ?? '').trim()
  if (!trimmed) return { data: null, error: { message: 'Comment cannot be empty.' } }

  const { data: row, error } = await supabase
    .from('post_comments')
    .insert({ post_id: postId, user_id: userId, content: trimmed })
    .select('id, post_id, user_id, content, created_at')
    .single()

  if (error) return { data: null, error }

  const { data: byId, error: profileErr } = await getProfilesByIds([userId])
  if (profileErr) return { data: null, error: profileErr }

  return {
    data: {
      id: row.id,
      post_id: row.post_id,
      user_id: row.user_id,
      content: row.content,
      author_name: byId.get(userId)?.full_name ?? 'Duit Mana? user',
      avatar_url: byId.get(userId)?.avatar_url ?? null,
      created_at: row.created_at,
    },
    error: null,
  }
}

/**
 * Read-only helper for the post composer's transaction picker.
 * Owned by socialService because expenseService (Member 1) is empty and
 * reserved for another branch.
 *
 * Returns the user's recent expenses joined with category and account
 * display names, shaped for the composer UI:
 *   { id, amount, description, transaction_date, category_name, account_name }
 */
export async function getRecentTransactionsForPost(userId) {
  if (!userId) return { data: null, error: { message: 'userId is required' } }

  const { data: rows, error } = await supabase
    .from('transactions')
    .select(
      `id, title, description, merchant, amount, transaction_date,
       category:categories ( name ),
       account:accounts!transactions_account_id_fkey ( name )`
    )
    .eq('user_id', userId)
    .eq('transaction_type', 'expense')
    .order('transaction_date', { ascending: false })
    .limit(100)

  if (error) return { data: null, error }

  const data = rows.map((r) => ({
    id: r.id,
    amount: r.amount,
    // Migration 009: title is the required label; description is optional
    title: r.title ?? r.description ?? 'Expense',
    merchant: r.merchant ?? null,
    transaction_date: r.transaction_date,
    category_name: r.category?.name ?? 'Uncategorised',
    account_name: r.account?.name ?? '—',
  }))
  return { data, error: null }
}

/** Map a raw posts row (with optional joined transaction) to the display
    shape used by the feed and Profile. Privacy: never include the amount
    when `hide_amount` is true, even for the author's own posts.
    `likedIds` (optional Set) marks posts the current user already liked. */
function toDisplayPost(r, byId, likedIds = null, ownTx = null) {
  const profile = byId.get(r.author_id)
  // Snapshot columns (written by the author on create/edit) let friends
  // see the shared transaction's metadata without any access to the
  // author's private transactions table.
  const showAmount = !r.hide_amount && ownTx?.amount != null
  return {
    id: r.id,
    author_id: r.author_id,
    author_name: profile?.full_name ?? 'Duit Mana? user',
    avatar_url: profile?.avatar_url ?? null,
    content: r.content,
    transaction_id: r.transaction_id,
    image_url: r.image_url ?? null,
    photos: (r.photos ?? []).map((ph) => ph.storage_path ?? ph),
    hide_amount: r.hide_amount,
    transaction_title: r.transaction_title ?? ownTx?.title ?? null,
    transaction_category: r.transaction_category ?? null,
    transaction_merchant: r.transaction_merchant ?? null,
    amount: !r.hide_amount
      ? (r.transaction_amount ?? ownTx?.amount ?? null)
      : null,
    transaction_date: showAmount ? ownTx?.transaction_date ?? null : null,
    like_count: r.like_count,
    liked: likedIds ? likedIds.has(r.id) : false,
    comment_count: r.comment_count,
    created_at: r.created_at,
  }
}

/**
 * Fetch the set of post ids the user has liked, for marking feed rows.
 * RLS on post_likes lets the caller see likes only on posts they can
 * already read, so this never leaks foreign likes.
 */
async function getLikedPostIds(userId, postIds) {
  if (postIds.length === 0) return { data: new Set(), error: null }
  const { data, error } = await supabase
    .from('post_likes')
    .select('post_id')
    .eq('user_id', userId)
    .in('post_id', postIds)
  if (error) return { data: null, error }
  return { data: new Set(data.map((r) => r.post_id)), error: null }
}

/** Shared select for feed/own-post queries (joined tx via `!left`). */
const POST_SELECT = `id, author_id, content, transaction_id, hide_amount, like_count,
  comment_count, created_at, image_url,
  transaction_title, transaction_category, transaction_merchant, transaction_amount,
  photos:post_photos ( id, storage_path )`

/**
 * Fetch ONLY the user's own posts (Profile "My Posts"). Author RLS
 * guarantees visibility; the join keeps own-transaction amounts (owner
 * can read own transactions).
 */
export async function getUserPosts(userId) {
  if (!userId) return { data: null, error: { message: 'userId is required' } }

  const { data: rows, error } = await supabase
    .from('posts')
    .select(POST_SELECT)
    .eq('author_id', userId)
    .order('created_at', { ascending: false })

  if (error) return { data: null, error }

  const postAuthorIds = [...new Set(rows.map((r) => r.author_id))]
  const { data: byId, error: profileErr } = await getProfilesByIds(postAuthorIds)
  if (profileErr) return { data: null, error: profileErr }

  // Which of my posts have I liked? (Profile shows liked state too.)
  const { data: likedIds, error: likeErr } = await getLikedPostIds(
    userId,
    rows.map((r) => r.id)
  )
  if (likeErr) return { data: null, error: likeErr }

  // Warm post-photo URLs in one batch call (My Posts gallery).
  const photoPaths = rows.flatMap((r) => (r.photos ?? []).map((ph) => ph.storage_path ?? ph))
  if (photoPaths.length > 0) {
    warmPostPhotoUrls(photoPaths).catch(() => {})
  }

  return { data: rows.map((r) => toDisplayPost(r, byId, likedIds)), error: null }
}

/**
 * Create a post. 006 RLS checks author_id = auth.uid() AND that the
 * attached transaction (if any) belongs to the author.
 * @param payload { content, transactionId, hideAmount }
 */
export async function createPost(
  userId,
  {
    content,
    transactionId = null,
    hideAmount = false,
    imageUrl = null,
    photoPaths = [],
    snapshot = null,
  }
) {
  const { data, error } = await supabase
    .from('posts')
    .insert({
      author_id: userId,
      content,
      transaction_id: transactionId,
      hide_amount: hideAmount,
      image_url: imageUrl,
      transaction_title: snapshot?.title ?? null,
      transaction_category: snapshot?.category ?? null,
      transaction_merchant: snapshot?.merchant ?? null,
      transaction_amount: snapshot?.amount ?? null,
    })
    .select(POST_SELECT)
    .single()

  if (error) return { data: null, error }

  // Persist the gallery rows (paths inside post-images). The primary
  // image (imageUrl) is included as the first row so the feed shows ALL
  // photos, not just the extras.
  const galleryPaths = [
    ...new Set(
      [
        ...(imageUrl ? [imageToPath(imageUrl)] : []),
        ...photoPaths.map((p) => imageToPath(p)),
      ]
    ),
  ]
  if (galleryPaths.length > 0) {
    const { error: pErr } = await supabase.from('post_photos').insert(
      galleryPaths.map((path) => ({
        post_id: data.id,
        user_id: userId,
        storage_path: path,
      }))
    )
    if (pErr) return { data: null, error: pErr }
  }

  const { data: byId, error: profileErr } = await getProfilesByIds([userId])
  if (profileErr) return { data: null, error: profileErr }
  return { data: toDisplayPost(data, byId), error: null }
}

/** Derives a storage path from a post-images public URL. */
function imageToPath(url) {
  const idx = url.indexOf('/post-images/')
  return idx >= 0 ? 'post-images/' + url.slice(idx + '/post-images/'.length) : url
}

/**
 * Upload a post photo to the `post-images` Storage bucket (public,
 * 10 MB, image MIME types only — see migration 009). Files live under
 * `${userId}/<uuid>.<ext>` so Storage RLS can scope uploads/deletes to
 * the owner's folder.
 * @returns { data: { publicUrl, path }, error }
 */
export async function uploadPostImage(userId, file) {
  if (!userId || !file) return { data: null, error: { message: 'Missing file or user.' } }

  // Some browsers hand iPhone photos over with an EMPTY file.type but an
  // .heic/.heif extension — accept those; migration 009's bucket allows
  // image/heic explicitly.
  const rawExt = (file.name.split('.').pop() || '').toLowerCase()
  const heicish = ['heic', 'heif'].includes(rawExt) || file.type === 'image/heic' || file.type === 'image/heif'
  const isImage = (file.type && file.type.startsWith('image/')) || heicish
  if (!isImage) {
    return { data: null, error: { message: 'Please choose an image file (JPG, PNG, GIF or WebP).' } }
  }
  if (file.size > 10 * 1024 * 1024) {
    return { data: null, error: { message: 'Photo must be 10 MB or smaller.' } }
  }

  // Resize/re-encode before upload. HEIC sources can't be decoded by
  // canvas, so compressImage falls back to the original file and the
  // upload proceeds exactly as before.
  const compressed = await compressImage(file, COMPRESSION_PRESETS.photo)
  const ext = (compressed.name.split('.').pop() || '').toLowerCase()
  const stillHeic = ['heic', 'heif'].includes(ext)

  const uniqueId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  const path = `${userId}/${uniqueId}.${ext || 'jpg'}`

  const { error } = await supabase.storage.from('post-images').upload(path, compressed, {
    // Empty file.type (common for HEIC picks) must still be sent as an
    // image MIME type or the storage layer may sniff/serve it wrong.
    contentType: compressed.type || (stillHeic ? 'image/heic' : 'image/jpeg'),
    upsert: false,
  })
  if (error) return { data: null, error }

  const {
    data: { publicUrl },
  } = supabase.storage.from('post-images').getPublicUrl(path)
  return { data: { publicUrl, path }, error: null }
}

/**
 * Best-effort cleanup of an uploaded post image — used when post creation
 * fails AFTER the upload succeeded, so no orphaned files linger in Storage.
 * Errors are swallowed by design.
 */
export async function deletePostImage(path) {
  if (!path) return
  try {
    await supabase.storage.from('post-images').remove([path])
    invalidateSignedUrl(POST_IMAGE_BUCKET, path.replace(/^post-images\//, ''))
  } catch {
    // best-effort only
  }
}

/**
 * Update a post owned by `userId` (RLS: author only). Note: amount is
 * derived from the joined transaction, never a column on posts.
 * @param payload { content, transactionId, hideAmount }
 */
/**
 * Update a post owned by `userId` (RLS: author only).
 *
 * `imageUrl` is tri-state: a string replaces/adds the photo, `null`
 * removes it, and `undefined` leaves the existing photo untouched.
 */
export async function updatePost(
  postId,
  userId,
  { content, transactionId, hideAmount, imageUrl, snapshot = undefined }
) {
  const patch = {
    content,
    transaction_id: transactionId ?? null,
    hide_amount: hideAmount,
  }
  if (imageUrl !== undefined) patch.image_url = imageUrl
  if (snapshot !== undefined) {
    patch.transaction_title = snapshot?.title ?? null
    patch.transaction_category = snapshot?.category ?? null
    patch.transaction_merchant = snapshot?.merchant ?? null
    patch.transaction_amount = snapshot?.amount ?? null
  }

  const { data, error } = await supabase
    .from('posts')
    .update(patch)
    .eq('id', postId)
    .eq('author_id', userId)
    .select(POST_SELECT)
    .single()

  if (error) return { data: null, error }
  const { data: byId, error: profileErr } = await getProfilesByIds([userId])
  if (profileErr) return { data: null, error: profileErr }
  return { data: toDisplayPost(data, byId), error: null }
}

/**
 * Rewrites a post's whole gallery (post_photos rows). Paths must be
 * 'post-images/<user>/<file>' storage paths; duplicates are dropped.
 * RLS: only the author can insert/delete rows for their own post.
 */
export async function setPostPhotos(postId, userId, paths) {
  const unique = [...new Set(paths.filter(Boolean))]
  const del = await supabase
    .from('post_photos')
    .delete()
    .eq('post_id', postId)
    .eq('user_id', userId)
  if (del.error) return { error: del.error }
  if (unique.length === 0) return { error: null }
  const { error } = await supabase.from('post_photos').insert(
    unique.map((path) => ({ post_id: postId, user_id: userId, storage_path: path }))
  )
  return { error }
}

/**
 * Best-effort extraction of the Storage object path from a public URL:
 * `…/storage/v1/object/public/post-images/<userId>/<uuid>.<ext>` →
 * `<userId>/<uuid>.<ext>`. Returns null when the URL doesn't match the
 * bucket pattern (e.g. a foreign URL), in which case cleanup is skipped.
 */
export function extractStoragePathFromUrl(publicUrl) {
  if (!publicUrl || typeof publicUrl !== 'string') return null
  const marker = '/object/public/post-images/'
  const idx = publicUrl.indexOf(marker)
  if (idx === -1) return null
  const path = publicUrl.slice(idx + marker.length)
  return path.includes('/') ? path : null
}

/** Delete a post owned by `userId` (RLS: author only; likes and comments
    cascade via FK on delete cascade in 006). */
export async function deletePost(postId, userId) {
  const { data, error } = await supabase
    .from('posts')
    .delete()
    .eq('id', postId)
    .eq('author_id', userId)
    .select('id')

  if (error) return { data: null, error }
  if (!data || data.length === 0) {
    return { data: null, error: { message: 'Post not found or you are not its author.' } }
  }
  return { data: data[0], error: null }
}

/** Signed URL for one post photo path (post-images bucket), cache-backed
    so lightbox/gallery re-clicks reuse the browser's image cache. */
export async function getPostPhotoUrl(path) {
  if (!path) return null
  // Some stored paths include a leading 'post-images/' — strip it so the
  // lookup doesn't double the prefix and fail.
  const clean = path.replace(/^post-images\//, '')
  return getSignedUrl(POST_IMAGE_BUCKET, clean, async (p) => {
    const { data, error } = await supabase.storage
      .from(POST_IMAGE_BUCKET)
      .createSignedUrl(p, 60 * 60)
    if (error) return null
    return data?.signedUrl ?? null
  })
}

/** Batch-signs post_photos storage paths into the signed-URL cache in
    ONE createSignedUrls call, so feed loads warm every gallery image
    without per-image round-trips. Returns a Map { path -> url|null }. */
export async function warmPostPhotoUrls(paths) {
  const cleaned = paths
    .filter((p) => p && p.startsWith('post-images/'))
    .map((p) => p.replace(/^post-images\//, ''))
  return warmSignedUrls(POST_IMAGE_BUCKET, cleaned, async (missing) => {
    const { data, error } = await supabase.storage
      .from(POST_IMAGE_BUCKET)
      .createSignedUrls(missing, 60 * 60)
    const map = new Map()
    if (!error) {
      for (const item of data ?? []) map.set(item.path, item.signedUrl ?? null)
    }
    return map
  })
}
