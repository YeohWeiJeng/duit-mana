/**
 * Group details — members, shared expenses, who-owes-whom, adding an
 * expense (equal or custom split), recording repayments and deleting an
 * expense (with confirmation). Demo-backed by the in-memory groupStore.
 */
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Check, Plus, Trash2, X } from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import Modal from '../../components/common/Modal'
import ConfirmDialog from '../../components/common/ConfirmDialog'
import MemberPicker from '../../components/common/MemberPicker'
import Pagination from '../../components/common/Pagination'
import Button from '../../components/common/Button'
import { Avatar } from '../../components/common/Navbar'
import { useFab } from '../../components/common/FabContext'
import {
  getGroup,
  subscribe,
  addGroupExpense,
  deleteGroupExpense,
  addRepayment,
  inviteMember,
  cancelInvitation,
  acceptInvitation,
  closeGroup,
  reactivateGroup,
  MY_ID,
} from '../../data/mock/groupStore'
import { formatCurrency } from '../../utils/formatCurrency'

const EXPENSES_PER_PAGE_DESKTOP = 4
const EXPENSES_PER_PAGE_MOBILE = 3
const REPAYMENTS_PER_PAGE = 7

/** Tracks whether the viewport is mobile-width so tables can adapt their
    page size. Listens to CSS-media parity instead of guessing widths. */
function useIsMobileViewport() {
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches
  )
  useEffect(() => {
    const query = window.matchMedia('(max-width: 767px)')
    const onChange = (e) => setIsMobile(e.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return isMobile
}

function useGroup(groupId) {
  const [group, setGroup] = useState(() => getGroup(groupId))
  useEffect(() => subscribe((groups) => setGroup(groups.find((g) => g.id === groupId) ?? null)), [groupId])
  return group
}

function timeLabel(iso) {
  return new Date(iso).toLocaleDateString('en-MY', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
}

/** Settlement suggestions: greedy match of debtors to creditors. */
function suggestSettlements(members) {
  const debtors = members
    .filter((m) => Number(m.net_balance) < -0.004)
    .map((m) => ({ ...m, left: -Number(m.net_balance) }))
  const creditors = members
    .filter((m) => Number(m.net_balance) > 0.004)
    .map((m) => ({ ...m, left: Number(m.net_balance) }))

  const moves = []
  let i = 0
  let j = 0
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].left, creditors[j].left)
    moves.push({ from: debtors[i], to: creditors[j], amount: pay })
    debtors[i].left -= pay
    creditors[j].left -= pay
    if (debtors[i].left < 0.005) i++
    if (creditors[j].left < 0.005) j++
  }
  return moves
}

/* ---------------- Add expense modal ---------------- */

function AddExpenseModal({ open, onClose, group }) {
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [payerId, setPayerId] = useState(MY_ID)
  const [splitMode, setSplitMode] = useState('equal')
  // Custom amounts keyed by user_id (strings bound to inputs).
  const [custom, setCustom] = useState({})
  // Only ACTIVE members can be part of a split — invited people have not
  // joined the group yet.
  const activeMembers = group.members.filter((m) => m.status !== 'invited')
  const [participants, setParticipants] = useState(() => new Set(activeMembers.map((m) => m.user_id)))
  const [error, setError] = useState('')

  const splitMembers = activeMembers.filter((m) => participants.has(m.user_id))

  function equalShares() {
    const perHead = Number(amount) / splitMembers.length
    return splitMembers.map((m) => ({
      user_id: m.user_id,
      amount: Math.round(perHead * 100) / 100,
    }))
  }

  function customShares() {
    return splitMembers.map((m) => ({
      user_id: m.user_id,
      amount: Number(custom[m.user_id] ?? 0),
    }))
  }

  function reset() {
    setDescription('')
    setAmount('')
    setPayerId(MY_ID)
    setSplitMode('equal')
    setCustom({})
    setParticipants(new Set(activeMembers.map((m) => m.user_id)))
    setError('')
  }

  function submit(e) {
    e.preventDefault()
    setError('')

    const amountNumber = Number(amount)
    if (!description.trim()) {
      setError('Please describe the expense.')
      return
    }
    if (!amount || Number.isNaN(amountNumber) || amountNumber <= 0) {
      setError('Please enter a valid amount.')
      return
    }
    if (splitMembers.length === 0) {
      setError('At least one member must share this expense.')
      return
    }

    let splits
    if (splitMode === 'equal') {
      splits = equalShares()
      const rounding = amountNumber - splits.reduce((t, s) => t + s.amount, 0)
      if (Math.abs(rounding) > 0.02 * splits.length) {
        setError('Something went wrong with the equal split. Please try again.')
        return
      }
    } else {
      splits = customShares()
      const total = splits.reduce((t, s) => t + s.amount, 0)
      if (splits.some((s) => Number.isNaN(s.amount) || s.amount < 0)) {
        setError('Custom shares must be zero or positive numbers.')
        return
      }
      if (Math.abs(total - amountNumber) > 0.005) {
        setError(
          `Custom shares add up to RM ${total.toFixed(2)} but the expense is RM ${amountNumber.toFixed(2)}.`
        )
        return
      }
    }

    addGroupExpense(group.id, {
      payerId,
      description: description.trim(),
      amount: amountNumber,
      splitMode,
      splits,
    })
    reset()
    onClose()
  }

  const inputClass =
    'w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'

  return (
    <Modal open={open} onClose={onClose} title="Add Group Expense" maxWidth="max-w-md">
      <form onSubmit={submit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-expense/30 bg-expense/10 px-3 py-2 text-sm text-expense"
          >
            {error}
          </div>
        )}

        <div>
          <label htmlFor="ge-desc" className="mb-1 block text-sm font-medium text-ink/80">
            Description
          </label>
          <input
            id="ge-desc"
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. Dinner at Teoheng"
            className={inputClass}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="ge-amount" className="mb-1 block text-sm font-medium text-ink/80">
              Amount (RM)
            </label>
            <input
              id="ge-amount"
              type="number"
              min="0"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="ge-payer" className="mb-1 block text-sm font-medium text-ink/80">
              Paid by
            </label>
            <select
              id="ge-payer"
              value={payerId}
              onChange={(e) => setPayerId(e.target.value)}
              className={inputClass}
            >
              {activeMembers.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.user_id === MY_ID ? 'You' : m.full_name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Split mode tabs */}
        <div>
          <p className="mb-1 text-sm font-medium text-ink/80">Split</p>
          <div
            role="tablist"
            aria-label="Split mode"
            className="grid grid-cols-2 gap-1 rounded-2xl bg-primary-light/25 p-1"
          >
            {[
              { value: 'equal', label: 'Equally' },
              { value: 'custom', label: 'Custom amounts' },
            ].map((tab) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={splitMode === tab.value}
                onClick={() => setSplitMode(tab.value)}
                className={`rounded-xl px-2 py-2 text-sm font-semibold transition ${
                  splitMode === tab.value ? 'bg-primary text-white' : 'text-ink/60 hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Participants + per-member shares */}
        <div className="rounded-2xl border border-primary-light bg-primary-light/10 p-3">
          <ul className="space-y-2">
            {activeMembers.map((m) => {
              const checked = participants.has(m.user_id)
              const share =
                splitMode === 'equal'
                  ? checked && splitMembers.length > 0
                    ? Number(amount) / splitMembers.length
                    : 0
                  : Number(custom[m.user_id] ?? 0)
              return (
                <li key={m.user_id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      setParticipants((prev) => {
                        const next = new Set(prev)
                        if (e.target.checked) next.add(m.user_id)
                        else next.delete(m.user_id)
                        return next
                      })
                    }}
                    aria-label={`Include ${m.full_name} in split`}
                    className="h-4 w-4 shrink-0 accent-primary"
                  />
                  <Avatar name={m.full_name} colorIndex={m.full_name.length % 4} />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">
                    {m.user_id === MY_ID ? 'You' : m.full_name}
                  </span>
                  {splitMode === 'equal' ? (
                    <span className="text-sm font-semibold text-ink/70">
                      {checked ? formatCurrency(share) : '—'}
                    </span>
                  ) : (
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={custom[m.user_id] ?? ''}
                      onChange={(e) =>
                        setCustom((prev) => ({ ...prev, [m.user_id]: e.target.value }))
                      }
                      disabled={!checked}
                      aria-label={`Amount for ${m.full_name}`}
                      placeholder="0.00"
                      className="w-24 rounded-lg border border-primary-light bg-white px-2 py-1.5 text-sm text-ink outline-none focus:border-primary disabled:opacity-40"
                    />
                  )}
                </li>
              )
            })}
          </ul>
          {splitMode === 'custom' && (
            <p className="mt-2 text-xs text-ink/50">
              Shares must add up to exactly RM {Number(amount || 0).toFixed(2)}.
            </p>
          )}
        </div>

        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" className="flex-1">
            Add Expense
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/* ---------------- Repayment modal ---------------- */

function RepaymentModal({ open, onClose, group }) {
  const [toId, setToId] = useState('')
  const [amount, setAmount] = useState('')
  const [error, setError] = useState('')
  const activeMembers = group.members.filter((m) => m.status !== 'invited')

  function submit(e) {
    e.preventDefault()
    setError('')
    const amountNumber = Number(amount)
    if (!toId) {
      setError('Please choose who receives the payment.')
      return
    }
    if (!amount || Number.isNaN(amountNumber) || amountNumber <= 0) {
      setError('Please enter a valid amount.')
      return
    }
    // Repayments are always recorded from the current user.
    addRepayment(group.id, { fromId: MY_ID, toId, amount: amountNumber })
    setToId('')
    setAmount('')
    setError('')
    onClose()
  }

  const inputClass =
    'w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'

  return (
    <Modal open={open} onClose={onClose} title="Record Repayment" maxWidth="max-w-md">
      <form onSubmit={submit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-expense/30 bg-expense/10 px-3 py-2 text-sm text-expense"
          >
            {error}
          </div>
        )}
        {/* From is always the current user — only the receiver is chosen */}
        <div>
          <label htmlFor="rep-to" className="mb-1 block text-sm font-medium text-ink/80">
            To (who receives your payment)
          </label>
          <select
            id="rep-to"
            value={toId}
            onChange={(e) => setToId(e.target.value)}
            className={inputClass}
          >
            <option value="">Choose member</option>
            {activeMembers
              .filter((m) => m.user_id !== MY_ID)
              .map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.full_name}
                </option>
              ))}
          </select>
        </div>
        <div>
          <label htmlFor="rep-amount" className="mb-1 block text-sm font-medium text-ink/80">
            Amount (RM)
          </label>
          <input
            id="rep-amount"
            type="number"
            min="0"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
            className={inputClass}
          />
        </div>
        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" className="flex-1">
            Record Repayment
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/* ---------------- Invite members modal ---------------- */

/**
 * Owner invites friends to the group. Tapping invites (pending until the
 * invitee accepts); untapping cancels the pending invitation.
 *
 * NOTE for the group-module owner (WJ): the real implementation should
 * send an INVITATION (notification + group_members row with status
 * 'invited', or a dedicated group_invitations table — see
 * planning/ARCHITECTURE_SUGGESTIONS.md item A6), never silently add a
 * member. Acceptance happens on the invitee's side from the notification.
 */
function InviteModal({ open, onClose, group }) {
  const [pickedIds, setPickedIds] = useState(() => new Set())

  function invite(id) {
    setPickedIds((prev) => new Set(prev).add(id))
    inviteMember(group.id, id)
  }

  function cancel(id) {
    setPickedIds((prev) => {
      const next = new Set(prev)
      next.delete(id)
      return next
    })
    cancelInvitation(group.id, id)
  }

  return (
    <Modal open={open} onClose={onClose} title="Invite Members" maxWidth="max-w-md">
      <MemberPicker
        variant="invite"
        selectedIds={pickedIds}
        onInvite={invite}
        onToggle={cancel}
        declinedIds={(group.invites ?? [])
          .filter((i) => i.status === 'declined')
          .map((i) => i.user_id)}
        // Hide people already invited/active — except those picked in this
        // session, who must stay visible so they can be cancelled.
        excludeIds={group.members
          .filter((m) => !pickedIds.has(m.user_id))
          .map((m) => m.user_id)}
        label="Invite members"
        searchLabel="Search friends to invite"
        emptyText="All your friends are already invited or members."
        hint="Invite sends a pending invitation — Cancel withdraws it (demo only)."
      />
    </Modal>
  )
}

/* ---------------- Page ---------------- */

export default function GroupDetails() {
  const { id } = useParams()
  const group = useGroup(id)
  const [expenseModalOpen, setExpenseModalOpen] = useState(false)
  const [repayModalOpen, setRepayModalOpen] = useState(false)
  const [memberModalOpen, setMemberModalOpen] = useState(false)
  const [deleting, setDeleting] = useState(null)
  const [confirmingClose, setConfirmingClose] = useState(false)
  const [expensePage, setExpensePage] = useState(1)
  const [repaymentPage, setRepaymentPage] = useState(1)
  const fab = useFab()

  const isClosed = group?.status === 'closed'
  const isOwner = group?.owner_id === MY_ID || group?.members.some(
    (m) => m.user_id === MY_ID && m.is_owner
  )

  // Sorted lists drive the paginated tables.
  const sortedExpenses = useMemo(
    () =>
      group
        ? [...group.expenses].sort((a, b) => new Date(b.date) - new Date(a.date))
        : [],
    [group]
  )
  const sortedRepayments = useMemo(
    () =>
      group
        ? [...group.repayments].sort((a, b) => new Date(b.date) - new Date(a.date))
        : [],
    [group]
  )

  // Mobile shows 3 expenses per page, desktop 4.
  const isMobile = useIsMobileViewport()
  const expensesPerPage = isMobile
    ? EXPENSES_PER_PAGE_MOBILE
    : EXPENSES_PER_PAGE_DESKTOP

  // Clamp pages during render (derived state, no effect needed) so the
  // user never sits past the last page after deletions shrink the list.
  const expensePageShown = Math.min(
    expensePage,
    Math.max(1, Math.ceil(sortedExpenses.length / expensesPerPage))
  )
  const repaymentPageShown = Math.min(
    repaymentPage,
    Math.max(1, Math.ceil(sortedRepayments.length / REPAYMENTS_PER_PAGE))
  )

  // Register the Add Expense modal as this page's mobile FAB action
  // (active groups only — closed groups are read-only).
  useEffect(() => {
    if (!group || group.status === 'closed') return undefined
    fab?.setAction({
      label: 'Add Expense',
      content: <AddExpenseModal onClose={() => setExpenseModalOpen(false)} group={group} />,
    })
    return () => fab?.setAction(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group?.id, group?.status])

  const settlements = useMemo(
    () => (group ? suggestSettlements(group.members) : []),
    [group]
  )

  if (!group) {
    return (
      <MainLayout title="Group Details">
        <div className="mx-auto max-w-2xl">
          <p className="rounded-card border border-primary-light/60 bg-white p-10 text-center text-sm text-ink/60">
            Group not found.
          </p>
        </div>
      </MainLayout>
    )
  }

  const me = group.members.find((m) => m.user_id === MY_ID)
  const myBalance = me ? Number(me.net_balance) : 0
  const deletingExpense = group.expenses.find((e) => e.id === deleting)

  const sectionClass =
    'overflow-hidden rounded-card border border-primary-light/60 bg-white shadow-[0_8px_24px_rgba(17,17,17,0.08)]'
  const headingClass =
    'border-b border-primary-light/50 bg-primary-light/20 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-ink/60'

  return (
    <MainLayout title={group.name}>
      <div className="mx-auto max-w-2xl space-y-4">
        <Link
          to="/groups"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:text-primary/80"
        >
          <ArrowLeft size={16} />
          Back to Groups
        </Link>

        {group.description && (
          <p className="text-sm text-ink/60">{group.description}</p>
        )}

        {/* Your balance summary */}
        <div className="rounded-card bg-gradient-to-r from-primary to-primary/70 p-5 text-white shadow-[0_12px_32px_rgba(62,54,176,0.35)]">
          <p className="text-sm text-white/80">Your balance in this group</p>
          <p className="mt-1 text-3xl font-bold">
            {myBalance < 0 && '−'}
            {formatCurrency(Math.abs(myBalance))}
          </p>
          <p className="mt-1 text-sm text-white/80">
            {myBalance < -0.004
              ? 'you owe the group'
              : myBalance > 0.004
                ? 'the group owes you'
                : 'all settled up'}
          </p>
        </div>

        {/* Members */}
        <section aria-labelledby="members-heading" className={sectionClass}>
          <div className="flex items-center justify-between border-b border-primary-light/50 bg-primary-light/20 px-4 py-2">
            <h2 id="members-heading" className="text-xs font-semibold uppercase tracking-wide text-ink/60">
              Members ({group.members.filter((m) => m.status !== 'invited').length})
            </h2>
            {!isClosed && (
              <Button size="sm" variant="secondary" onClick={() => setMemberModalOpen(true)}>
                <Plus size={14} />
                Invite
              </Button>
            )}
          </div>
          <ul className="divide-y divide-primary-light/40">
            {group.members.map((m) => {
              const invited = m.status === 'invited'
              return (
                <li key={m.user_id} className="flex items-center gap-3 px-4 py-3">
                  <Avatar name={m.full_name} colorIndex={m.full_name.length % 4} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">
                      {m.user_id === MY_ID ? 'You' : m.full_name}
                      {m.is_owner && (
                        <span className="ml-2 rounded-full bg-periwinkle/60 px-2 py-0.5 text-[10px] font-semibold text-ink/70">
                          Owner
                        </span>
                      )}
                      {invited && (
                        <span className="ml-2 rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent">
                          Invited
                        </span>
                      )}
                    </p>
                  </div>
                  {invited ? (
                    m.user_id === MY_ID ? (
                      // Self-only acceptance: I can accept MY invitation
                      // here; nobody can accept on someone else's behalf.
                      <button
                        type="button"
                        onClick={() => acceptInvitation(group.id, MY_ID)}
                        className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-income px-3 text-xs font-semibold text-white transition hover:bg-income/90"
                      >
                        <Check size={14} />
                        Accept
                      </button>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Cancel invitation for ${m.full_name}`}
                        onClick={() => cancelInvitation(group.id, m.user_id)}
                        className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-expense/40 bg-white px-3 text-xs font-semibold text-expense transition hover:bg-expense/10"
                      >
                        <X size={14} />
                        <span className="hidden sm:inline">Cancel invitation</span>
                      </button>
                    )
                  ) : (
                    <p
                      className={`shrink-0 text-sm font-semibold ${
                        Number(m.net_balance) > 0.004
                          ? 'text-income'
                          : Number(m.net_balance) < -0.004
                            ? 'text-expense'
                            : 'text-ink/50'
                      }`}
                    >
                      {Number(m.net_balance) < 0 && '−'}
                      {formatCurrency(Math.abs(Number(m.net_balance)))}
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
        </section>

        {/* Who owes whom — structured table so name length never moves
            the amount column around (esp. on mobile). */}
        {settlements.length > 0 && (
          <section aria-labelledby="settle-heading" className={sectionClass}>
            <h2 id="settle-heading" className={headingClass}>
              Who Owes Whom
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[20rem] text-sm">
                <thead>
                  {/* Mobile: centered (avatar above name, saves width);
                      desktop (sm:): left-aligned side-by-side avatar+name */}
                  <tr className="border-b border-primary-light/50 text-center text-xs font-semibold text-ink/50 sm:text-left">
                    <th scope="col" className="px-3 py-2 font-semibold sm:px-4">From</th>
                    <th scope="col" className="px-3 py-2 font-semibold sm:px-4">To</th>
                    <th scope="col" className="pr-6 pl-3 py-2 text-right font-semibold sm:pr-4 sm:pl-3">
                      Amount
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-primary-light/40">
                  {settlements.map((s, index) => (
                    <tr key={index}>
                      <td className="px-3 py-3 text-center sm:px-4 sm:text-left">
                        <span className="flex flex-col items-center gap-1 sm:flex-row sm:items-center sm:gap-2">
                          <Avatar name={s.from.full_name} colorIndex={s.from.full_name.length % 4} />
                          <span className="max-w-[6rem] truncate font-medium text-ink sm:max-w-none sm:flex-1">
                            {s.from.user_id === MY_ID ? 'You' : s.from.full_name}
                          </span>
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center sm:px-4 sm:text-left">
                        <span className="flex flex-col items-center gap-1 sm:flex-row sm:items-center sm:gap-2">
                          <Avatar name={s.to.full_name} colorIndex={s.to.full_name.length % 4} />
                          <span className="max-w-[6rem] truncate font-medium text-ink sm:max-w-none sm:flex-1">
                            {s.to.user_id === MY_ID ? 'You' : s.to.full_name}
                          </span>
                        </span>
                      </td>
                      {/* Extra right padding on mobile keeps the amount
                          visually balanced with the From column's left edge */}
                      <td className="pr-6 pl-3 py-3 text-right font-semibold whitespace-nowrap text-expense sm:px-3">
                        {formatCurrency(s.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border-t border-primary-light/50 px-4 py-3">
              <Button variant="secondary" className="w-full" onClick={() => setRepayModalOpen(true)}>
                Record a Repayment
              </Button>
            </div>
          </section>
        )}

        {/* Closed banner (shown instead of action affordances) */}
        {isClosed && (
          <p className="rounded-2xl border border-ink/15 bg-ink/5 px-4 py-3 text-sm text-ink/60">
            This group is closed — history is read-only. No new expenses,
            repayments or invites.
          </p>
        )}

        {/* Expenses */}
        <section aria-labelledby="expenses-heading" className={sectionClass}>
          <div className="flex items-center justify-between border-b border-primary-light/50 bg-primary-light/20 px-4 py-2">
            <h2 id="expenses-heading" className="text-xs font-semibold uppercase tracking-wide text-ink/60">
              Expenses ({group.expenses.length})
            </h2>
            {!isClosed && (
              <Button size="sm" className="hidden md:inline-flex" onClick={() => setExpenseModalOpen(true)}>
                <Plus size={14} />
                Add Expense
              </Button>
            )}
          </div>
          {group.expenses.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-ink/50">
              No expenses yet — add one to start splitting.
            </p>
          ) : (
            <>
            <ul className="divide-y divide-primary-light/40">
              {sortedExpenses
                .slice((expensePageShown - 1) * expensesPerPage, expensePageShown * expensesPerPage)
                .map((expense) => {
                  const myShare = expense.splits.find((s) => s.user_id === MY_ID)
                  return (
                    <li key={expense.id} className="px-4 py-3">
                      <div className="flex items-start gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-ink">
                            {expense.description}
                          </p>
                          <p className="text-xs text-ink/50">
                            {expense.payer_id === MY_ID ? 'You' : expense.payer_name} paid ·{' '}
                            {timeLabel(expense.date)} · {expense.split_mode} split
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-bold text-ink">
                            {formatCurrency(Number(expense.amount))}
                          </p>
                          {myShare && (
                            <p className="text-xs text-ink/50">
                              your share {formatCurrency(Number(myShare.amount))}
                            </p>
                          )}
                        </div>
                        {!isClosed && (
                          <button
                            type="button"
                            aria-label={`Delete expense ${expense.description}`}
                            onClick={() => setDeleting(expense.id)}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink/40 transition hover:bg-expense/10 hover:text-expense"
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-ink/40">
                        Split:{' '}
                        {expense.splits
                          .map((s) => `${s.user_id === MY_ID ? 'you' : s.full_name} ${formatCurrency(Number(s.amount))}`)
                          .join(', ')}
                      </p>
                    </li>
                  )
                })}
            </ul>
            <Pagination
              page={expensePageShown}
              totalPages={Math.ceil(sortedExpenses.length / expensesPerPage)}
              onPageChange={setExpensePage}
              label="Expenses pages"
            />
            </>
          )}
        </section>

        {/* Repayments history */}
        {group.repayments.length > 0 && (
          <section aria-labelledby="repayments-heading" className={sectionClass}>
            <h2 id="repayments-heading" className={headingClass}>
              Repayments ({group.repayments.length})
            </h2>
            {/* Horizontal scroll mitigation: on very narrow screens the
                fixed-width columns keep their alignment instead of
                squashing; the row simply scrolls. */}
            <div className="overflow-x-auto">
              <ul className="divide-y divide-primary-light/40">
                {sortedRepayments
                  .slice((repaymentPageShown - 1) * REPAYMENTS_PER_PAGE, repaymentPageShown * REPAYMENTS_PER_PAGE)
                  .map((r) => (
                    <li
                      key={r.id}
                      className="flex min-w-[19rem] items-center gap-2 px-4 py-3 text-sm"
                    >
                      <Check size={16} className="shrink-0 text-income" />
                      <span className="min-w-0 flex-1 text-ink">
                        {r.from_id === MY_ID ? 'You' : r.from_name} paid{' '}
                        {r.to_id === MY_ID ? 'you' : r.to_name}
                      </span>
                      {/* Desktop: date + time; mobile: date only */}
                      <span
                        className="hidden shrink-0 text-xs text-ink/50 sm:inline"
                        aria-hidden="true"
                      >
                        {new Date(r.date).toLocaleString('en-MY', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </span>
                      <span className="shrink-0 text-xs text-ink/50 sm:hidden">
                        {new Date(r.date).toLocaleDateString('en-MY', {
                          day: 'numeric',
                          month: 'short',
                        })}
                      </span>
                      {/* Fixed width so amounts of different lengths never
                          shift the date column's vertical alignment */}
                      <span className="w-20 shrink-0 text-right font-semibold text-income">
                        {formatCurrency(Number(r.amount))}
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
            <Pagination
              page={repaymentPageShown}
              totalPages={Math.ceil(sortedRepayments.length / REPAYMENTS_PER_PAGE)}
              onPageChange={setRepaymentPage}
              label="Repayments pages"
            />
          </section>
        )}

        <AddExpenseModal
          open={expenseModalOpen}
          onClose={() => setExpenseModalOpen(false)}
          group={group}
        />
        <RepaymentModal open={repayModalOpen} onClose={() => setRepayModalOpen(false)} group={group} />
        <InviteModal open={memberModalOpen} onClose={() => setMemberModalOpen(false)} group={group} />

        {/* Group lifecycle: owner only. Close (settled groups only) /
            Reactivate. Members see nothing here. */}
        {isOwner && (
          <section aria-label="Group lifecycle" className="pt-2">
            {isClosed ? (
              <div className="rounded-card border border-primary-light/60 bg-white p-5 text-center shadow-[0_8px_24px_rgba(17,17,17,0.08)]">
                <p className="text-sm text-ink/60">
                  This group is closed. Its history stays available to every
                  member.
                </p>
                <Button variant="secondary" className="mt-3 w-full" onClick={() => reactivateGroup(group.id)}>
                  Reactivate Group
                </Button>
              </div>
            ) : (
              (() => {
                const unsettled = group.members.filter(
                  (m) => m.status !== 'invited' && Number(m.net_balance) !== 0
                )
                const canClose = unsettled.length === 0
                return (
                  <div className="rounded-card border border-primary-light/60 bg-white p-5 text-center shadow-[0_8px_24px_rgba(17,17,17,0.08)]">
                    <p className="text-sm text-ink/60">
                      Done with this group? Close it to make it read-only.
                    </p>
                    {unsettled.length > 0 && (
                      <p className="mt-1 text-xs text-ink/50">
                        Settle all balances first ({unsettled.length} member
                        {unsettled.length === 1 ? '' : 's'} still unsettled).
                      </p>
                    )}
                    <Button
                      variant="secondary"
                      className="mt-3 w-full"
                      disabled={!canClose}
                      onClick={() => setConfirmingClose(true)}
                    >
                      Close Group
                    </Button>
                  </div>
                )
              })()
            )}
          </section>
        )}

        <ConfirmDialog
          open={confirmingClose}
          title={`Close "${group.name}"?`}
          message="The group becomes read-only: no new expenses, repayments or invites. Everyone's history stays visible, and you can reactivate the group at any time."
          confirmLabel="Close Group"
          onConfirm={() => {
            closeGroup(group.id)
            setConfirmingClose(false)
          }}
          onClose={() => setConfirmingClose(false)}
        />

        <ConfirmDialog
          open={!!deleting}
          title="Delete this expense?"
          message={`"${deletingExpense?.description ?? ''}" (${formatCurrency(
            Number(deletingExpense?.amount ?? 0)
          )}) will be removed and everyone's balance in this group will be recalculated. This cannot be undone.`}
          confirmLabel="Delete Expense"
          onConfirm={() => {
            deleteGroupExpense(group.id, deleting)
            setDeleting(null)
          }}
          onClose={() => setDeleting(null)}
        />
      </div>
    </MainLayout>
  )
}
