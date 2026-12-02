/**
 * Demo group store — module-level mutable state so group edits (create,
 * add expense, repay, delete expense) survive navigation between the
 * Groups list and GroupDetails pages within a session. The backend phase
 * replaces every exported function with a Supabase query; pages otherwise
 * stay unchanged.
 *
 * net_balance is RECOMPUTED from expenses + repayments on every mutation
 * (delta-based) rather than stored as truth — same invariant the real
 * schema should enforce.
 */
import { mockGroups as seedGroups } from './index'
import { mockProfile } from './index'

export const MY_ID = mockProfile[0].id

// Seed balances are recomputed at init — the stored JSON values are not
// trusted as truth (they had drifted from the expenses/repayments).
let groups = seedGroups.map((g) => ({ ...g, members: computeBalances(g) }))
const listeners = new Set()

function uid(prefix) {
  return `${prefix}-demo-${Date.now()}-${Math.floor(Math.random() * 1000)}`
}

function notify() {
  for (const listener of listeners) listener(groups)
}

/** Returns the group's net balance per member, recomputed from scratch:
    paid − owed + repayments sent − repayments received. */
export function computeBalances(group) {
  const totals = new Map(group.members.map((m) => [m.user_id, 0]))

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
    net_balance: (totals.get(m.user_id) ?? 0).toFixed(2),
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
 * Creates a group. memberIds: ids of INITIAL members besides the creator
 * (the creator is always added as owner) — demo requires at least one so
 * a group is never a single-person group.
 */
export function createGroup(name, description, memberIds = []) {
  const group = {
    id: uid('grp'),
    name,
    description: description || '',
    members: [
      { user_id: MY_ID, full_name: mockProfile[0].full_name, is_owner: true, net_balance: '0.00' },
      ...memberIds.map((id) => ({
        user_id: id,
        full_name: FRIEND_DIRECTORY.find((f) => f.user_id === id)?.full_name ?? '?',
        is_owner: false,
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

/**
 * Demo "friend directory" — the pool of people who can be added to a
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

export function addGroupMember(groupId, userId) {
  const name = FRIEND_DIRECTORY.find((f) => f.user_id === userId)?.full_name
  if (!name) return getGroup(groupId)
  updateGroup(groupId, (g) => {
    if (g.members.some((m) => m.user_id === userId)) return g
    return {
      ...g,
      members: [...g.members, { user_id: userId, full_name: name, is_owner: false, net_balance: '0.00' }],
    }
  })
  return getGroup(groupId)
}

/**
 * Adds a group expense and returns the group. splits: [{user_id, amount}]
 * in numeric ringgit — already validated by the caller.
 */
export function addGroupExpense(groupId, { payerId, description, amount, splitMode, splits, date }) {
  updateGroup(groupId, (g) => ({
    ...g,
    expenses: [
      ...g.expenses,
      {
        id: uid('exp'),
        payer_id: payerId,
        payer_name: g.members.find((m) => m.user_id === payerId)?.full_name ?? '?',
        description,
        amount: Number(amount).toFixed(2),
        split_mode: splitMode,
        splits: splits.map((s) => ({
          user_id: s.user_id,
          full_name: g.members.find((m) => m.user_id === s.user_id)?.full_name ?? '?',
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

/** Demo convenience for untoggling in the Add Members modal. A real app
    would instead cancel a pending invite — owned by the group module. */
export function removeGroupMember(groupId, userId) {
  updateGroup(groupId, (g) => ({
    ...g,
    members: g.members.filter((m) => m.user_id !== userId),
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
        from_name: g.members.find((m) => m.user_id === fromId)?.full_name ?? '?',
        to_id: toId,
        to_name: g.members.find((m) => m.user_id === toId)?.full_name ?? '?',
        amount: Number(amount).toFixed(2),
        date: new Date().toISOString(),
      },
    ],
  }))
  return getGroup(groupId)
}
