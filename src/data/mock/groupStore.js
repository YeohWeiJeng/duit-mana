/**
 * Demo group store — module-level mutable state so group edits (create,
 * invite, add expense, repay, delete expense) survive navigation between
 * the Groups list and GroupDetails pages within a session. The backend
 * phase replaces every exported function with a Supabase query; pages
 * otherwise stay unchanged.
 *
 * net_balance is RECOMPUTED from expenses + repayments on every mutation
 * (delta-based) rather than stored as truth — same invariant the real
 * schema should enforce.
 *
 * Membership mirrors the recommended group_members schema: every member
 * row carries a status ('active' | 'invited'). Invited members have NOT
 * joined yet — they are excluded from balances, splits and settlements
 * until they accept.
 */
import { mockGroups as seedGroups } from './index'
import { mockProfile } from './index'

export const MY_ID = mockProfile[0].id

// Seed balances are recomputed at init — the stored JSON values are not
// trusted as truth (they had drifted from the expenses/repayments). Seed
// members default to 'active' status (only new invites start pending).
let groups = seedGroups.map((g) => ({
  ...g,
  members: computeBalances({
    ...g,
    members: g.members.map((m) => ({ ...m, status: m.status ?? 'active' })),
  }),
}))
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
 * Creates a group. memberIds: ids of friends to INVITE at creation — the
 * creator joins as active owner; invitees start with 'invited' status
 * and must accept before they appear in splits or balances.
 */
export function createGroup(name, description, inviteIds = []) {
  const group = {
    id: uid('grp'),
    name,
    description: description || '',
    members: [
      { user_id: MY_ID, full_name: nameFor(MY_ID), is_owner: true, status: 'active', net_balance: '0.00' },
      ...inviteIds.map((id) => ({
        user_id: id,
        full_name: nameFor(id),
        is_owner: false,
        status: 'invited',
        net_balance: '0.00',
      })),
    ],
    expenses: [],
    repayments: [],
    created_at: new Date().toISOString(),
  }
  groups = [group, ...groups]
  notify()
  return group
}

/** Owner invites a friend: pending until they accept. Real app sends a
    notification; a dedicated group_invitations table is suggested in
    planning/ARCHITECTURE_SUGGESTIONS.md (A6). */
export function inviteMember(groupId, userId) {
  const name = nameFor(userId)
  updateGroup(groupId, (g) => {
    const existing = g.members.find((m) => m.user_id === userId)
    if (existing) return g
    return {
      ...g,
      members: [
        ...g.members,
        { user_id: userId, full_name: name, is_owner: false, status: 'invited', net_balance: '0.00' },
      ],
    }
  })
  return getGroup(groupId)
}

/** Demo convenience for untoggling in the Invite modal: cancels a
    pending invitation (or removes an active member in demo spirit). */
export function cancelInvitation(groupId, userId) {
  updateGroup(groupId, (g) => ({
    ...g,
    members: g.members.filter((m) => m.user_id !== userId),
  }))
  return getGroup(groupId)
}

/** Invitee accepts: flips status to active and they join the splits. */
export function acceptInvitation(groupId, userId) {
  updateGroup(groupId, (g) => ({
    ...g,
    members: g.members.map((m) =>
      m.user_id === userId ? { ...m, status: 'active' } : m
    ),
  }))
  return getGroup(groupId)
}

/**
 * Adds a group expense and returns the group. splits: [{user_id, amount}]
 * in numeric ringgit — already validated by the caller. Callers must only
 * include ACTIVE members (the UI enforces this).
 */
export function addGroupExpense(groupId, { payerId, description, amount, splitMode, splits, date }) {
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
  updateGroup(groupId, (g) => ({
    ...g,
    expenses: g.expenses.filter((e) => e.id !== expenseId),
  }))
  return getGroup(groupId)
}

export function addRepayment(groupId, { fromId, toId, amount }) {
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
