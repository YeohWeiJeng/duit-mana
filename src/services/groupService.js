import { supabase } from '../lib/supabaseClient'

/**
 * groupService — Supabase CRUD for the group expense module.
 * Schema (migrations 004/005): expense_groups, group_members
 * (registered OR external), group_expenses, expense_splits, repayments,
 * and the derived group_member_balances view (never write net_balance).
 *
 * Member identity: rows with user_id are registered app users; rows with
 * user_id NULL + is_external true are people added by name only. All
 * money math references the group_members row id (member_id), so
 * external members participate like anyone else.
 */

/* ---------------- helpers ---------------- */

function flattenBalances(rows) {
  return (rows ?? []).map((b) => ({
    member_id: b.member_id,
    group_id: b.group_id,
    user_id: b.user_id,
    display_name: b.display_name,
    is_external: b.is_external,
    net_balance: Number(b.net_balance ?? 0),
  }))
}

/** View rows → the member shape the pages render (mirrors the old mock). */
function membersWithBalances(balances, groups) {
  return balances.map((b) => {
    const row = groups[b.group_id]?.find((r) => r.id === b.member_id)
    return {
      id: b.member_id,
      group_id: b.group_id,
      user_id: b.user_id,
      display_name: b.display_name,
      is_external: b.is_external,
      role: row?.role ?? 'member',
      status: row?.role === 'pending' ? 'pending' : 'active',
      net_balance: b.net_balance.toFixed(2),
    }
  })
}

/* ---------------- groups ---------------- */

/**
 * All groups I belong to or own, with members + derived balances
 * attached. Used by the Groups list page.
 */
export async function getMyGroups() {
  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Fetch membership rows first, then fetch only the groups they point to.
  // Declined members no longer see the group on their own Groups page
  // (the row is kept owner-side so historical splits stay attributable).
  const { data: myMemberships, error: mmErr } = await supabase
    .from('group_members')
    .select('group_id')
    .eq('user_id', user.id)
    .in('role', ['owner', 'member', 'pending'])
  if (mmErr) throw mmErr

  const groupIds = [...new Set((myMemberships ?? []).map((m) => m.group_id))]
  const sentinel = '00000000-0000-0000-0000-000000000000'
  const { data: groups, error } = await supabase
    .from('expense_groups')
    .select('*')
    .in('id', groupIds.length ? groupIds : [sentinel])
    .order('created_at', { ascending: false })
  if (error) throw error

  const myIds = (groups ?? []).map((g) => g.id)
  const [membersRes, balancesRes] = await Promise.all([
    supabase
      .from('group_members')
      .select('*')
      .in('group_id', myIds.length ? myIds : [sentinel])
      .order('joined_at', { ascending: true }),
    supabase
      .from('group_member_balances')
      .select('*')
      .in('group_id', myIds.length ? myIds : [sentinel]),
  ])
  if (membersRes.error) throw membersRes.error
  if (balancesRes.error) throw balancesRes.error

  const membersByGroup = new Map()
  for (const m of membersRes.data ?? []) {
    if (!membersByGroup.has(m.group_id)) membersByGroup.set(m.group_id, [])
    membersByGroup.get(m.group_id).push(m)
  }

  return (groups ?? []).map((g) => ({
    ...g,
    members: membersWithBalances(
      flattenBalances((balancesRes.data ?? []).filter((b) => b.group_id === g.id)),
      membersByGroup
    ),
    expenses: [], // list page doesn't render expenses; details page fetches them
    repayments: [],
  }))
}

export async function getGroupDetail(groupId) {
  const [{ data: group, error }, membersRes, expensesRes, repaymentsRes, invitesRes] =
    await Promise.all([
      supabase.from('expense_groups').select('*').eq('id', groupId).single(),
      supabase
        .from('group_members')
        .select('*')
        .eq('group_id', groupId)
        .order('joined_at', { ascending: true }),
      supabase
        .from('group_expenses')
        .select(
          `id, group_id, title, description, category_id, amount, split_mode,
           expense_date, created_at,
           payer:payer_member_id ( id, user_id, display_name ),
           splits:expense_splits ( id, member_id, amount, items, account_id, description )`
        )
        .eq('group_id', groupId)
        .order('expense_date', { ascending: false }),
      supabase
        .from('repayments')
        .select(
          `id, group_id, amount, repayment_date,
           from:from_member_id ( id, user_id, display_name ),
           to:to_member_id ( id, user_id, display_name )`
        )
        .eq('group_id', groupId)
        .order('repayment_date', { ascending: false }),
      supabase
        .from('group_invitations')
        .select('id, to_user, status')
        .eq('group_id', groupId),
    ])
  if (error) throw error

  const { data: balances, error: bErr } = await supabase
    .from('group_member_balances')
    .select('*')
    .eq('group_id', groupId)
  if (bErr) throw bErr

  const members = (membersRes.data ?? []).map((m) => ({
    id: m.id,
    group_id: m.group_id,
    user_id: m.user_id,
    display_name: m.display_name,
    is_external: m.is_external,
    role: m.role,
    status: m.role === 'pending' ? 'pending' : 'active',
    net_balance:
      flattenBalances(balances).find((b) => b.member_id === m.id)?.net_balance?.toFixed(2) ??
      '0.00',
  }))
  const memberName = (memberId) =>
    members.find((m) => m.id === memberId)?.display_name ?? '—'

  return {
    ...group,
    members,
    invitations: invitesRes.data ?? [],
    expenses: (expensesRes.data ?? []).map((e) => ({
      id: e.id,
      payer_id: e.payer?.id ?? null,
      payer_name: e.payer?.display_name ?? '—',
      description: e.description,
      amount: e.amount,
      split_mode: e.split_mode,
      date: e.expense_date,
      title: e.title ?? e.description,
      splits: (e.splits ?? []).map((s) => ({
        member_id: s.member_id,
        user_id:
          members.find((m) => m.id === s.member_id)?.user_id ?? null,
        full_name: memberName(s.member_id),
        amount: s.amount,
        items: s.items ?? [],
        description: s.description ?? null,
      })),
    })),
    repayments: (repaymentsRes.data ?? []).map((r) => ({
      id: r.id,
      from_id: r.from?.id ?? null,
      from_name: r.from?.display_name ?? '—',
      to_id: r.to?.id ?? null,
      to_name: r.to?.display_name ?? '—',
      amount: r.amount,
      date: r.repayment_date,
    })),
  }
}

/**
 * Creates a group. Registered members: array of { user_id, full_name } to
 * add directly (MVP direct-add). External members: display-name strings.
 */
export async function createGroup(name, description, { users = [], externalNames = [] } = {}) {
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const { data: group, error } = await supabase
    .from('expense_groups')
    .insert({ name, description: description || null, owner_id: user.id })
    .select()
    .single()
  if (error) throw error

  // Store the creator's real name — 'You' is a per-viewer label computed
  // at render time, never persisted (other members would see it too).
  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name')
    .eq('id', user.id)
    .single()

  // Registered users are INVITED (they accept from their Groups page);
  // external members are added directly by name.
  const rows = [
    {
      group_id: group.id,
      user_id: user.id,
      display_name: profile?.full_name ?? 'Owner',
      role: 'owner',
      is_external: false,
    },
    ...externalNames
      .map((n) => n.trim())
      .filter(Boolean)
      .map((name) => ({
        group_id: group.id,
        user_id: null,
        display_name: name,
        role: 'member',
        is_external: true,
      })),
  ]
  const { error: mErr } = await supabase.from('group_members').insert(rows)
  if (mErr) throw mErr

  const inviteRows = users
    .filter((u) => u.user_id !== user.id)
    .map((u) => ({
      group_id: group.id,
      from_user: user.id,
      to_user: u.user_id,
    }))
  if (inviteRows.length > 0) {
    const { error: iErr } = await supabase
      .from('group_invitations')
      .insert(inviteRows)
    if (iErr) throw iErr
  }
  return group
}

/**
 * Adds members to an existing group: registered friends as
 * { user_id, full_name } objects and/or external people by display name.
 */
export async function addMembers(groupId, { users = [], externalNames = [] } = {}) {
  const rows = [
    ...users.map((u) => ({
      group_id: groupId,
      user_id: u.user_id,
      display_name: u.full_name,
      role: 'member',
      is_external: false,
    })),
    ...externalNames
      .map((n) => n.trim())
      .filter(Boolean)
      .map((name) => ({
        group_id: groupId,
        user_id: null,
        display_name: name,
        role: 'member',
        is_external: true,
      })),
  ]
  if (rows.length === 0) return
  const { error } = await supabase.from('group_members').insert(rows)
  if (error) throw error
}

/**
 * Owner removes a member:
 * - pending member → cancels the invitation; the row stays as 'declined'
 *   (guest) so any already-recorded splits remain attributable.
 * - active member → row stays; role flips to 'declined' via update so
 *   their historical splits keep a name, but they no longer appear in
 *   new-split pickers.
 */
export async function removeMember(groupId, memberId) {
  const { data: member, error: fErr } = await supabase
    .from('group_members')
    .select('id, user_id, role')
    .eq('id', memberId)
    .eq('group_id', groupId)
    .single()
  if (fErr) throw fErr

  if (member.role === 'pending' && member.user_id) {
    // Cancel the pending invitation — the decline trigger flips the
    // member row to 'declined'.
    const { data: inv } = await supabase
      .from('group_invitations')
      .select('id')
      .eq('group_id', groupId)
      .eq('to_user', member.user_id)
      .eq('status', 'sent')
      .maybeSingle()
    if (inv) {
      const { error } = await supabase
        .from('group_invitations')
        .delete()
        .eq('id', inv.id)
      if (error) throw error
      return
    }
  }

  if (member.role === 'declined') {
    // Already declined: hard-delete the row. The owner's explicit
    // "remove" on a declined guest clears them from the list entirely —
    // past splits keep their name via the splits' own display snapshot.
    const { error } = await supabase
      .from('group_members')
      .delete()
      .eq('id', memberId)
      .eq('group_id', groupId)
    if (error) throw error
    return
  }

  const { error } = await supabase
    .from('group_members')
    .update({ role: 'declined' })
    .eq('id', memberId)
    .eq('group_id', groupId)
  if (error) throw error
}

/* ---------------- lifecycle ---------------- */

export async function closeGroup(groupId) {
  const balances = flattenBalances(
    await supabase
      .from('group_member_balances')
      .select('*')
      .eq('group_id', groupId)
      .then((r) => r.data)
  )
  const unsettled = balances.filter((b) => Math.abs(b.net_balance) > 0.004)
  if (unsettled.length > 0) {
    return {
      ok: false,
      error: 'All balances must be settled before the group can be closed.',
    }
  }
  const { error } = await supabase
    .from('expense_groups')
    .update({ status: 'closed', closed_at: new Date().toISOString() })
    .eq('id', groupId)
  if (error) throw error
  return { ok: true }
}

export async function reactivateGroup(groupId) {
  const { error } = await supabase
    .from('expense_groups')
    .update({ status: 'active', closed_at: null })
    .eq('id', groupId)
  if (error) throw error
  return { ok: true }
}

/* ---------------- expenses ---------------- */

/**
 * Adds a group expense with splits. `payerMemberId` is a group_members
 * row id; `splits` is [{ member_id, amount }] — equal or custom, both
 * computed by the caller.
 */
/**
 * Adds an item-based group expense. Each member carries their own
 * items/description; their split amount = the sum of their items.
 * The payer fronts the whole bill (their personal expense transaction
 * is created here); other members' debts live in the group balances
 * until they record repayments (which create their own transactions).
 *
 * members: [{ member_id, items: [{name, price}], description, account_id }]
 *   account_id is only meaningful for the current user's own row.
 */
export function sumItems(items) {
  return (
    Math.round(
      (items ?? [])
        .filter((i) => (i.name ?? '').trim() && Number(i.price) > 0)
        .reduce((sum, i) => sum + Number(i.price), 0) * 100
    ) / 100
  )
}

export async function addGroupExpense(
  groupId,
  { title, categoryId, payerMemberId, payerAccountId, date, splitMode = 'items', members }
) {
  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Validate + shape member splits. Items mode: each member's amount =
  // their item sum. Equal/custom modes: amounts arrive precomputed with
  // empty items (the modal computes them).
  const shaped = (members ?? []).map((m) => {
    const items = (m.items ?? [])
      .filter((i) => (i.name ?? '').trim() && Number(i.price) > 0)
      .map((i) => ({
        name: i.name.trim().slice(0, 120),
        price: Number(Number(i.price).toFixed(2)),
      }))
    const amount =
      splitMode === 'items'
        ? sumItems(items)
        : Number(m.amount)
    if (!(amount > 0)) {
      throw new Error('Every included member must have a positive share.')
    }
    return {
      member_id: m.member_id,
      items,
      amount: amount.toFixed(2),
      description: (m.description ?? '').trim() || null,
      account_id: m.account_id || null,
    }
  })
  if (shaped.length === 0) {
    throw new Error('At least one member must be part of this expense.')
  }

  // Consistency guard: the splits must sum to the expense total in every mode
  const total = shaped.reduce((sum, sp) => sum + Number(sp.amount), 0)

  const mode = ['equal', 'custom', 'items'].includes(splitMode)
    ? splitMode
    : 'items'

  const { data: expense, error } = await supabase
    .from('group_expenses')
    .insert({
      group_id: groupId,
      payer_member_id: payerMemberId,
      title: (title ?? '').trim() || 'Group expense',
      category_id: categoryId ? Number(categoryId) : null,
      description: null,
      amount: total.toFixed(2),
      split_mode: mode,
      expense_date: new Date(date ?? new Date()).toISOString(),
      created_by: user.id,
    })
    .select()
    .single()
  if (error) throw error

  const { error: sErr } = await supabase
    .from('expense_splits')
    .insert(shaped.map((sp) => ({ ...sp, group_expense_id: expense.id })))
  if (sErr) throw sErr

  // Payer's personal transaction: the whole bill left THEIR account.
  // Other members' debts stay in the group balances until they repay
  // (repayments create their personal transactions).
  const payerSplit = shaped.find((sp) => sp.member_id === payerMemberId)
  const allItems = shaped.flatMap((sp) => sp.items)
  await supabase.from('transactions').insert({
    user_id: user.id,
    transaction_type: 'expense',
    amount: total.toFixed(2),
    title: (title ?? '').trim() || 'Group expense',
    description: `Fronted the bill for the group (others owe ${(
      total - Number(payerSplit?.amount ?? 0)
    ).toFixed(2)} back)`,
    items: allItems,
    category_id: categoryId ? Number(categoryId) : null,
    account_id: payerAccountId || null,
    merchant: null,
    transaction_date: new Date(date ?? new Date()).toISOString(),
  })

  return expense
}

export async function deleteGroupExpense(expenseId) {
  const { error } = await supabase
    .from('group_expenses')
    .delete()
    .eq('id', expenseId)
  if (error) throw error
}

/* ---------------- repayments ---------------- */

/**
 * Records a repayment and syncs it to the REPAYER's personal history:
 * a personal expense transaction from their chosen account. The receiver
 * gets NO income row — their group balance already rose when they fronted
 * the bill, so an income row would double-count in analytics.
 * account_id: the repayer's account the money leaves from (required when
 * the repayer is the current user; owner-declared repayments for others
 * still need the payer's account — pick from the payer's known account or
 * leave null if unknown).
 */
export async function addRepayment(
  groupId,
  { fromMemberId, toMemberId, amount, account_id, note }
) {
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const { data: group } = await supabase
    .from('expense_groups')
    .select('name')
    .eq('id', groupId)
    .single()

  const { error } = await supabase.from('repayments').insert({
    group_id: groupId,
    from_member_id: fromMemberId,
    to_member_id: toMemberId,
    amount: Number(amount).toFixed(2),
    created_by: user.id,
  })
  if (error) throw error

  // Personal-history sync for the person who paid back. Only insert when
  // the repayment is made from the current user's own account perspective
  // (account known); owner-declared repayments for third parties skip the
  // personal row (we cannot know their account and must not guess).
  if (account_id) {
    await supabase.from('transactions').insert({
      user_id: user.id,
      transaction_type: 'expense',
      amount: Number(amount).toFixed(2),
      title: 'Group repayment',
      description: `Paid back in ${group?.name ?? 'group'}${note ? ` — ${note}` : ''}`,
      items: [],
      category_id: null,
      account_id,
      merchant: null,
      transaction_date: new Date().toISOString(),
    })
  }
}

/* ---------------- invitations ---------------- */

/**
 * Owner invites a registered user: inserts a group_invitations row
 * (status 'sent'). The invitee accepts or declines from their Groups
 * page; the DB trigger adds the membership row on accept.
 */
export async function inviteMember(groupId, toUserId) {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const { error } = await supabase
    .from('group_invitations')
    .insert({
      group_id: groupId,
      from_user: user.id,
      to_user: toUserId,
    })
  if (error) throw error
}

/** Owner cancels a pending invitation they sent. */
export async function cancelInvitation(invitationId) {
  const { error } = await supabase
    .from('group_invitations')
    .delete()
    .eq('id', invitationId)
  if (error) throw error
}

/** Invitee accepts: flips status; the DB trigger inserts membership. */
export async function acceptInvitation(invitationId) {
  const { error } = await supabase
    .from('group_invitations')
    .update({ status: 'accepted', responded_at: new Date().toISOString() })
    .eq('id', invitationId)
  if (error) throw error
}

/** Invitee declines: flips status, row kept so the owner can re-invite. */
export async function declineInvitation(invitationId) {
  const { error } = await supabase
    .from('group_invitations')
    .update({ status: 'declined', responded_at: new Date().toISOString() })
    .eq('id', invitationId)
  if (error) throw error
}

/**
 * My pending invitations with group + inviter names — drives the
 * invitation cards on the Groups page.
 */
export async function getMyInvitations() {
  const {
    data: { user },
  } = await supabase.auth.getUser()

  // No embeds anywhere: group_invitations references auth.users (no FK
  // to profiles) and RLS can filter embeds for non-members — both proven
  // failure modes. Everything is fetched flat and stitched in code.
  const { data, error } = await supabase
    .from('group_invitations')
    .select('id, group_id, from_user, status, created_at')
    .eq('to_user', user.id)
    .eq('status', 'sent')
  if (error) throw error

  const rows = data ?? []
  if (rows.length === 0) return []

  const groupIds = [...new Set(rows.map((r) => r.group_id).filter(Boolean))]
  const inviterIds = [...new Set(rows.map((r) => r.from_user).filter(Boolean))]

  const [groupsRes, profilesRes] = await Promise.all([
    supabase
      .from('expense_groups')
      .select('id, name, description, status')
      .in('id', groupIds),
    supabase
      .from('profiles')
      .select('id, full_name')
      .in('id', inviterIds),
  ])
  if (groupsRes.error) throw groupsRes.error
  if (profilesRes.error) throw profilesRes.error

  const groupById = new Map((groupsRes.data ?? []).map((g) => [g.id, g]))
  const nameById = new Map((profilesRes.data ?? []).map((p) => [p.id, p.full_name]))

  // Diagnostic: if a group preview is missing, RLS filtered it — the
  // console line makes the silent failure visible during development.
  for (const r of rows) {
    if (!groupById.has(r.group_id)) {
      console.warn(
        `[invitations] group preview missing for group_id=${r.group_id} — ` +
        'the "Invited users can preview the group" policy did not match.'
      )
    }
  }

  return rows.map((r) => ({
    id: r.id,
    group: groupById.get(r.group_id) ?? null,
    inviterName: nameById.get(r.from_user) ?? 'a friend',
  }))
}

/** Pending invitations sent for a group (owner's invite modal state). */
export async function getGroupInvitations(groupId) {
  const { data, error } = await supabase
    .from('group_invitations')
    .select('id, to_user, status')
    .eq('group_id', groupId)
  if (error) throw error
  return data ?? []
}

/* ---------------- friends (for member pickers) ---------------- */

/** Accepted friends for pickers; owned by the social module's tables.
    friends references auth.users (not profiles), so the profile names
    are fetched in a second query — no FK exists for an embed. */
export async function getFriendOptions() {
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const { data: friendRows, error } = await supabase
    .from('friends')
    .select('friend_id')
    .eq('user_id', user.id)
  if (error) throw error

  const ids = (friendRows ?? []).map((f) => f.friend_id)
  if (ids.length === 0) return []

  const { data: profiles, error: pErr } = await supabase
    .from('profiles')
    .select('id, full_name')
    .in('id', ids)
  if (pErr) throw pErr

  return (profiles ?? []).map((p) => ({
    user_id: p.id,
    full_name: p.full_name ?? 'Friend',
  }))
}

/** Display name for a registered user (profiles lookup). */
export async function nameForAsync(userId) {
  const { data } = await supabase
    .from('profiles')
    .select('full_name')
    .eq('id', userId)
    .single()
  return data?.full_name ?? 'Friend'
}
