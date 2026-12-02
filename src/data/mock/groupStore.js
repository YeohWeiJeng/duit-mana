/**
 * Demo group store — module-level mutable state so group edits (create,
 * invite, add expense, repay, close, delete expense) survive navigation
 * between the Groups list and GroupDetails pages within a session. The
 * backend phase replaces every exported function with a Supabase query;
 * pages otherwise stay unchanged.
 *
 * Membership model mirrors the recommended schema (planning/
 * DATABASE_STRUCTURE_PLAN.md):
 * - members[] rows carry status 'active' | 'invited' (joined people).
 * - invites[] carries the invitation lifecycle per person:
 *   { user_id, status: 'pending' | 'declined' } — a declined invite is
 *   kept so the owner's invite modal can offer "Invite Again".
 * - Invited members are invisible to money math until they accept.
 * - Groups carry status 'active' | 'closed' (closed = read-only).
 * - net_balance is always RECOMPUTED from expenses + repayments, never
 *   trusted from stored values.
 */
import { mockGroups as seedGroups } from './index'
import { mockProfile } from './index'

export const MY_ID = mockProfile[0].id

// Seed balances are recomputed at init — stored values are not trusted
// (they had drifted from the expenses). Seed members default to 'active';
// seed groups default to 'active' status with an empty invite list.
const seededGroups = seedGroups.map((g) => ({
  ...g,
  status: g.status ?? 'active',
  invites: g.invites ?? [],
  // Seed owner: the is_owner member (mock JSON carries no owner_id).
  owner_id: g.owner_id ?? g.members.find((m) => m.is_owner)?.user_id,
  members: computeBalances({
    ...g,
    members: g.members.map((m) => ({ ...m, status: m.status ?? 'active' })),
  }),
}))

// Demo group where I am the INVITEE (not the owner) — shows the
// invitation card + self-only accept flow on the Groups page.
const invitedDemoGroup = {
  id: '44444444-0000-4000-8000-0000000000999',
  name: 'Badminton Kaki',
  description: 'Weekly court booking at Setapak',
  owner_id: 'b2c3d4e5-0001-4000-8000-000000000005',
  status: 'active',
  members: [
    { user_id: 'b2c3d4e5-0001-4000-8000-000000000005', full_name: 'Daniel Wong', is_owner: true, status: 'active', net_balance: '0.00' },
    { user_id: 'b2c3d4e5-0001-4000-8000-000000000006', full_name: 'Nurul Aisyah', is_owner: false, status: 'active', net_balance: '0.00' },
    { user_id: MY_ID, full_name: nameFor(MY_ID), is_owner: false, status: 'invited', net_balance: '0.00' },
  ],
  invites: [{ user_id: MY_ID, status: 'pending' }],
  expenses: [],
  repayments: [],
  created_at: new Date().toISOString(),
}

let groups = [invitedDemoGroup, ...seededGroups]
const listeners = new Set()

function uid(prefix) {
  return `${prefix}-demo-${Date.now()}-${Math.floor(Math.random() * 1000)}`
}

function notify() {
  for (const listener of listeners) listener(groups)
}

/**
 * Demo "friend directory" — the pool of people who can be invited to a
 * group. In the real app this becomes the user's accepted friends, most
 * recently active first; that query is owned by the social module
 * (Jason), so the store just consumes a list of {user_id, full_name}.
 */
export const FRIEND_DIRECTORY = [
  { user_id: 'b2c3d4e5-0001-4000-8000-000000000001', full_name: 'Wei Jeng' },
  { user_id: 'b2c3d4e5-0001-4000-8000-000000000002', full_name: 'Jason Tan' },
  { user_id: 'b2c3d4e5-0001-4000-8000-000000000003', full_name: 'Amirah Zulkifli' },
  { user_id: 'b2c3d4e5-0001-4000-8000-000000000005', full_name: 'Daniel Wong' },
  { user_id: 'b2c3d4e5-0001-4000-8000-000000000006', full_name: 'Nurul Aisyah' },
  { user_id: 'b2c3d4e5-0001-4000-8000-000000000007', full_name: 'Lim Wei Ken' },
  { user_id: 'b2c3d4e5-0001-4000-8000-000000000008', full_name: 'Priya Raman' },
]

function nameFor(userId) {
  return (
    mockProfile.find((p) => p.id === userId)?.full_name ??
    FRIEND_DIRECTORY.find((f) => f.user_id === userId)?.full_name ??
    '?'
  )
}

/** Returns the group's net balance per ACTIVE member, recomputed from
    scratch: paid − owed + repayments sent − repayments received. */
export function computeBalances(group) {
  const active = group.members.filter((m) => m.status !== 'invited')
  const totals = new Map(active.map((m) => [m.user_id, 0]))

  for (const expense of group.expenses) {
    for (const split of expense.splits) {
      if (!totals.has(split.user_id)) continue
      totals.set(split.user_id, totals.get(split.user_id) - Number(split.amount))
    }
    if (totals.has(expense.payer_id)) {
      totals.set(expense.payer_id, totals.get(expense.payer_id) + Number(expense.amount))
    }
  }

  for (const repayment of group.repayments) {
    if (totals.has(repayment.from_id)) {
      totals.set(repayment.from_id, totals.get(repayment.from_id) + Number(repayment.amount))
    }
    if (totals.has(repayment.to_id)) {
      totals.set(repayment.to_id, totals.get(repayment.to_id) - Number(repayment.amount))
    }
  }

  return group.members.map((m) => ({
    ...m,
    net_balance: totals.has(m.user_id) ? totals.get(m.user_id).toFixed(2) : '0.00',
  }))
}

export function getGroups() {
  return groups
}

export function getGroup(id) {
  return groups.find((g) => g.id === id) ?? null
}

export function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function updateGroup(groupId, updater) {
  groups = groups.map((g) =>
    g.id === groupId ? { ...updater(g), members: computeBalances(updater(g)) } : g
  )
  notify()
}

/**
 * Creates a group. inviteIds: friends to INVITE at creation — the
 * creator joins as active owner; invitees get a pending invitation and
 * must accept before they count in splits or balances.
 */
export function createGroup(name, description, inviteIds = []) {
  const group = {
    id: uid('grp'),
    name,
    description: description || '',
    owner_id: MY_ID,
    status: 'active',
    members: [
      { user_id: MY_ID, full_name: nameFor(MY_ID), is_owner: true, status: 'active', net_balance: '0.00' },
    ],
    invites: inviteIds.map((id) => ({ user_id: id, status: 'pending' })),
    expenses: [],
    repayments: [],
    created_at: new Date().toISOString(),
  }
  groups = [group, ...groups]
  notify()
  return group
}

/** Owner invites a friend: pending until they accept. Re-inviting
    someone who previously DECLINED is allowed (a new invitation row in
    the real schema — see ARCHITECTURE_SUGGESTIONS.md A6). The real app
    also sends a notification. */
export function inviteMember(groupId, userId) {
  updateGroup(groupId, (g) => {
    if (g.members.some((m) => m.user_id === userId && m.status !== 'invited')) return g
    if (g.members.some((m) => m.user_id === userId && m.status === 'invited')) {
      // Already invited (pending) — nothing to do.
      return g
    }
    const declinedInvite = (g.invites ?? []).find(
      (i) => i.user_id === userId && i.status === 'declined'
    )
    if (declinedInvite) {
      // Re-invite: flip the declined record back to pending.
      return {
        ...g,
        invites: g.invites.map((i) =>
          i.user_id === userId ? { ...i, status: 'pending' } : i
        ),
      }
    }
    return {
      ...g,
      members: [
        ...g.members,
        { user_id: userId, full_name: nameFor(userId), is_owner: false, status: 'invited', net_balance: '0.00' },
      ],
      invites: [...(g.invites ?? []), { user_id: userId, status: 'pending' }],
    }
  })
  return getGroup(groupId)
}

/** Owner cancels a pending invitation (demo: also the untoggle path). */
export function cancelInvitation(groupId, userId) {
  updateGroup(groupId, (g) => ({
    ...g,
    members: g.members.filter((m) => !(m.user_id === userId && m.status === 'invited')),
    invites: (g.invites ?? []).filter(
      (i) => !(i.user_id === userId && i.status === 'pending')
    ),
  }))
  return getGroup(groupId)
}

/** Invitee ACCEPTS: member becomes active and the invite record closes. */
export function acceptInvitation(groupId, userId) {
  updateGroup(groupId, (g) => ({
    ...g,
    members: g.members.map((m) =>
      m.user_id === userId ? { ...m, status: 'active' } : m
    ),
    invites: (g.invites ?? []).filter(
      (i) => !(i.user_id === userId && i.status === 'pending')
    ),
  }))
  return getGroup(groupId)
}

/** Invitee REJECTS: invited member row removed, invite recorded as
    declined so the owner later sees "Invite Again". */
export function rejectInvitation(groupId, userId) {
  updateGroup(groupId, (g) => ({
    ...g,
    members: g.members.filter((m) => !(m.user_id === userId && m.status === 'invited')),
    invites: (g.invites ?? []).map((i) =>
      i.user_id === userId && i.status === 'pending'
        ? { ...i, status: 'declined' }
        : i
    ),
  }))
  return getGroup(groupId)
}

/** Whether this person has previously declined an invite to the group
    (drives the "Invite Again" button state). */
export function hasDeclined(group, userId) {
  return (group.invites ?? []).some(
    (i) => i.user_id === userId && i.status === 'declined'
  )
}

/** Owner closes the group — allowed only when every active member's
    balance is settled. Returns { ok, error } like a real API would. */
export function closeGroup(groupId) {
  const group = getGroup(groupId)
  if (!group) return { ok: false, error: 'Group not found.' }
  const unsettled = group.members.filter(
    (m) => m.status !== 'invited' && Number(m.net_balance) !== 0
  )
  if (unsettled.length > 0) {
    return {
      ok: false,
      error: 'All balances must be settled before the group can be closed.',
    }
  }
  updateGroup(groupId, (g) => ({ ...g, status: 'closed', closed_at: new Date().toISOString() }))
  return { ok: true }
}

/** Owner reopens a closed group (fully reversible — no confirm needed). */
export function reactivateGroup(groupId) {
  updateGroup(groupId, (g) => ({ ...g, status: 'active', closed_at: null }))
  return { ok: true }
}

/**
 * Adds a group expense. splits: [{user_id, amount}] in numeric ringgit —
 * validated by the caller. Only ACTIVE members, and the group must not
 * be closed (closed groups are read-only).
 */
export function addGroupExpense(groupId, { payerId, description, amount, splitMode, splits, date }) {
  if (getGroup(groupId)?.status === 'closed') return getGroup(groupId)
  updateGroup(groupId, (g) => ({
    ...g,
    expenses: [
      ...g.expenses,
      {
        id: uid('exp'),
        payer_id: payerId,
        payer_name: nameFor(payerId),
        description,
        amount: Number(amount).toFixed(2),
        split_mode: splitMode,
        splits: splits.map((s) => ({
          user_id: s.user_id,
          full_name: nameFor(s.user_id),
          amount: Number(s.amount).toFixed(2),
        })),
        date: date ?? new Date().toISOString(),
      },
    ],
  }))
  return getGroup(groupId)
}

export function deleteGroupExpense(groupId, expenseId) {
  if (getGroup(groupId)?.status === 'closed') return getGroup(groupId)
  updateGroup(groupId, (g) => ({
    ...g,
    expenses: g.expenses.filter((e) => e.id !== expenseId),
  }))
  return getGroup(groupId)
}

export function addRepayment(groupId, { fromId, toId, amount }) {
  if (getGroup(groupId)?.status === 'closed') return getGroup(groupId)
  updateGroup(groupId, (g) => ({
    ...g,
    repayments: [
      ...g.repayments,
      {
        id: uid('rep'),
        from_id: fromId,
        from_name: nameFor(fromId),
        to_id: toId,
        to_name: nameFor(toId),
        amount: Number(amount).toFixed(2),
        date: new Date().toISOString(),
      },
    ],
  }))
  return getGroup(groupId)
}
