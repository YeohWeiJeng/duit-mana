/**
 * Group details — members, shared expenses, who-owes-whom, adding an
 * expense (equal or custom split), recording repayments and deleting an
 * expense (with confirmation). Demo-backed by the in-memory groupStore.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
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
import { useAuth } from '../../contexts/AuthContext'
import {
  getGroupDetail,
  addGroupExpense,
  deleteGroupExpense,
  addRepayment,
  addMembers,
  removeMember,
  closeGroup,
  reactivateGroup,
  getFriendOptions,
  inviteMember,
  cancelInvitation,
  sumItems,
} from '../../services/groupService'
import { getAccounts } from '../../services/accountService'
import { getCategories } from '../../services/expenseService'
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

/** Loads group detail from Supabase; `reload` refreshes after writes. */
function useGroup(groupId) {
  const [state, setState] = useState({ group: null, loading: true, error: '' })
  const reload = useCallback(async () => {
    try {
      const g = await getGroupDetail(groupId)
      setState({ group: g, loading: false, error: '' })
    } catch (err) {
      setState({ group: null, loading: false, error: err.message ?? 'Could not load this group.' })
    }
  }, [groupId])
  useEffect(() => {
    setState((s) => ({ ...s, loading: true }))
    reload()
  }, [reload])
  return { ...state, reload }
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

function AddExpenseModal({ open, onClose, group, myUserId, onSaved }) {
  const [title, setTitle] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 16))
  const myMember = group.members.find((m) => m.user_id === myUserId)
  const [payerId, setPayerId] = useState(myMember?.id ?? '')
  const [payerAccountId, setPayerAccountId] = useState('')
  const [myAccounts, setMyAccounts] = useState([])
  const [categories, setCategories] = useState([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  // Split mode: 'equal' | 'custom' | 'items'
  const [splitMode, setSplitMode] = useState('equal')
  const [totalInput, setTotalInput] = useState('')
  // Custom per-member amounts (strings bound to inputs)
  const [customAmounts, setCustomAmounts] = useState({})
  // Excluded members (equal mode) — Set of member ids
  const [excluded, setExcluded] = useState(() => new Set())

  // Per-member editor state (items mode): { memberId, items, description }.
  // Re-seeded whenever the group's member list changes (e.g. a guest is
  // added), so new members are always expensable.
  const membersKey = group.members.map((m) => m.id).join(',')
  const [entriesKey, setEntriesKey] = useState(membersKey)
  const [memberEntries, setMemberEntries] = useState(() =>
    group.members
      .filter((m) => m.role !== 'declined')
      .map((m) => ({ member_id: m.id, items: [], description: '' }))
  )
  if (membersKey !== entriesKey) {
    setEntriesKey(membersKey)
    setMemberEntries(
      group.members
        .filter((m) => m.role !== 'declined')
        .map((m) => ({ member_id: m.id, items: [], description: '' }))
    )
  }

  useEffect(() => {
    if (!open) return
    getAccounts().then(setMyAccounts).catch(() => setMyAccounts([]))
    getCategories().then(setCategories).catch(() => setCategories([]))
  }, [open])

  const eligible = memberEntries.filter((e) => {
    const m = group.members.find((mm) => mm.id === e.member_id)
    return m && m.role !== 'declined'
  })

  // Mode-specific derived values
  const itemsIncluded = memberEntries.filter((e) => sumItems(e.items) > 0)
  const itemsTotal = itemsIncluded.reduce((sum, e) => sum + sumItems(e.items), 0)
  const equalMembers = eligible.filter((e) => !excluded.has(e.member_id))
  const equalTotal = Number(totalInput) || 0
  const equalPerHead =
    equalMembers.length > 0
      ? Math.round((equalTotal / equalMembers.length) * 100) / 100
      : 0
  const customTotal = eligible.reduce(
    (sum, e) => sum + (Number(customAmounts[e.member_id]) || 0),
    0
  )
  const customValid =
    eligible.length > 0 &&
    Math.abs(customTotal - equalTotal) < 0.005 &&
    eligible.every((e) => Number(customAmounts[e.member_id]) > 0)

  // The effective total + the members participating (per mode)
  const total =
    splitMode === 'items'
      ? itemsTotal
      : splitMode === 'custom'
        ? customTotal
        : equalTotal
  const members = (() => {
    if (splitMode === 'items') {
      return itemsIncluded.map((e) => ({
        member_id: e.member_id,
        items: e.items,
        description: e.description,
        account_id: e.member_id === myMember?.id ? payerAccountId : null,
      }))
    }
    if (splitMode === 'custom') {
      return eligible.map((e) => ({
        member_id: e.member_id,
        items: [],
        description: '',
        amount: Number(customAmounts[e.member_id] ?? 0).toFixed(2),
        account_id: e.member_id === myMember?.id ? payerAccountId : null,
      }))
    }
    // equal: each included member carries their per-head share; the LAST
    // member absorbs the rounding remainder so shares sum EXACTLY to the
    // total (12 → 6 + 6, or 10 ÷ 3 → 3.33 + 3.33 + 3.34).
    return equalMembers.map((e, i) => {
      const isLast = i === equalMembers.length - 1
      const amount = isLast
        ? Math.round((equalTotal - equalPerHead * (equalMembers.length - 1)) * 100) / 100
        : equalPerHead
      return {
        member_id: e.member_id,
        items: [],
        description: '',
        amount: amount.toFixed(2),
        account_id: e.member_id === myMember?.id ? payerAccountId : null,
      }
    })
  })()

  function setEntry(memberId, patch) {
    setMemberEntries((entries) =>
      entries.map((e) => (e.member_id === memberId ? { ...e, ...patch } : e))
    )
  }

  function addItem(memberId) {
    const entry = memberEntries.find((e) => e.member_id === memberId)
    setEntry(memberId, {
      items: [...entry.items, { name: '', price: '' }],
    })
  }

  function setItem(memberId, idx, patch) {
    const entry = memberEntries.find((e) => e.member_id === memberId)
    setEntry(memberId, {
      items: entry.items.map((it, i) => (i === idx ? { ...it, ...patch } : it)),
    })
  }

  function removeItem(memberId, idx) {
    const entry = memberEntries.find((e) => e.member_id === memberId)
    setEntry(memberId, { items: entry.items.filter((_, i) => i !== idx) })
  }

  async function submit(e) {
    e.preventDefault()
    setError('')

    if (!title.trim()) {
      setError('Please enter a title.')
      return
    }
    if (!categoryId) {
      setError('Please pick a category.')
      return
    }
    if (!payerId) {
      setError('Please choose who paid.')
      return
    }
    if (splitMode === 'items' && members.length === 0) {
      setError('Every included member needs at least one priced item.')
      return
    }
    if (splitMode === 'equal') {
      if (equalTotal <= 0) {
        setError('Please enter the total amount.')
        return
      }
      if (equalMembers.length === 0) {
        setError('At least one member must share this expense.')
        return
      }
    }
    if (splitMode === 'custom' && !customValid) {
      setError(
        `Assigned amounts must all be positive and add up to RM ${equalTotal.toFixed(2)} (currently RM ${customTotal.toFixed(2)}).`
      )
      return
    }
    // The payer must be one of the participating members (they front the bill)
    if (!members.some((e) => e.member_id === payerId)) {
      setError('The payer must also share this expense.')
      return
    }

    setSaving(true)
    try {
      await addGroupExpense(group.id, {
        title: title.trim(),
        categoryId,
        payerMemberId: payerId,
        payerAccountId,
        date,
        splitMode,
        members,
      })
      onClose()
      onSaved?.()
    } catch (err) {
      setError(err.message ?? 'Could not save the expense.')
    } finally {
      setSaving(false)
    }
  }

  const inputClass =
    'w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'
  const memberById = (id) => group.members.find((m) => m.id === id)
  const nameOf = (m) => (m.user_id === myUserId ? 'You' : m.display_name)
  const fmt = (v) => formatCurrency(Number(v ?? 0))

  return (
    <Modal open={open} onClose={onClose} title="Add Group Expense" maxWidth="max-w-lg">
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
          <label htmlFor="ge-title" className="mb-1 block text-sm font-medium text-ink/80">
            Title
          </label>
          <input
            id="ge-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Dinner at Restaurant Teoheng"
            className={inputClass}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="ge-category" className="mb-1 block text-sm font-medium text-ink/80">
              Category
            </label>
            <select
              id="ge-category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className={inputClass}
            >
              <option value="">Choose a category</option>
              {(categories ?? [])
                .filter((c) => c.transaction_type === 'expense')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label htmlFor="ge-date" className="mb-1 block text-sm font-medium text-ink/80">
              Date &amp; time
            </label>
            <input
              id="ge-date"
              type="datetime-local"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={inputClass}
            />
          </div>
        </div>

        {/* Split mode tabs */}
        <div>
          <p className="mb-1 text-sm font-medium text-ink/80">How to split</p>
          <div
            role="tablist"
            aria-label="Split mode"
            className="grid grid-cols-3 gap-1 rounded-2xl bg-primary-light/25 p-1"
          >
            {[
              { value: 'equal', label: 'Total ÷ equal' },
              { value: 'custom', label: 'Assign amounts' },
              { value: 'items', label: 'Per-member items' },
            ].map((tab) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={splitMode === tab.value}
                onClick={() => setSplitMode(tab.value)}
                className={`rounded-xl px-2 py-2 text-xs font-semibold transition ${
                  splitMode === tab.value ? 'bg-primary text-white' : 'text-ink/60 hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {splitMode !== 'items' && (
          <div>
            <label htmlFor="ge-total" className="mb-1 block text-sm font-medium text-ink/80">
              Total amount (RM)
            </label>
            <input
              id="ge-total"
              type="number"
              min="0"
              step="0.01"
              value={totalInput}
              onChange={(e) => setTotalInput(e.target.value)}
              placeholder="0.00"
              className={inputClass}
            />
            {splitMode === 'equal' && equalMembers.length > 0 && equalTotal > 0 && (
              <p className="mt-1 text-xs text-ink/50">
                {equalMembers.length} member{equalMembers.length === 1 ? '' : 's'} sharing ·{' '}
                <span className="font-semibold">{fmt(equalPerHead)}</span> each
                {excluded.size > 0 && ' (excluded members pay nothing)'}
              </p>
            )}
            {splitMode === 'custom' && equalTotal > 0 && (
              <p
                className={`mt-1 text-xs ${
                  customValid ? 'text-income' : 'text-expense'
                }`}
              >
                Assigned so far: {fmt(customTotal)} of {fmt(equalTotal)}
                {customValid ? ' ✓' : ' — must add up exactly'}
              </p>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="ge-payer" className="mb-1 block text-sm font-medium text-ink/80">
              Paid by (fronted the bill)
            </label>
            <select
              id="ge-payer"
              value={payerId}
              onChange={(e) => setPayerId(e.target.value)}
              className={inputClass}
            >
              {group.members
                .filter((m) => m.role !== 'declined')
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {nameOf(m)}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label htmlFor="ge-payer-account" className="mb-1 block text-sm font-medium text-ink/80">
              From payer&apos;s account
            </label>
            <select
              id="ge-payer-account"
              value={payerAccountId}
              onChange={(e) => setPayerAccountId(e.target.value)}
              className={inputClass}
            >
              <option value="">Choose account</option>
              {myAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-ink/50">
              Only the payer&apos;s account moves money — the full bill leaves it.
            </p>
          </div>
        </div>

        {/* Equal mode: pick who shares */}
        {splitMode === 'equal' && (
          <div className="space-y-1.5 rounded-2xl border border-primary-light bg-primary-light/10 p-3">
            {eligible.map((entry) => {
              const m = memberById(entry.member_id)
              const isIn = !excluded.has(entry.member_id)
              return (
                <label
                  key={entry.member_id}
                  className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-sm"
                >
                  <input
                    type="checkbox"
                    checked={isIn}
                    onChange={(e) =>
                      setExcluded((prev) => {
                        const next = new Set(prev)
                        if (e.target.checked) next.delete(entry.member_id)
                        else next.add(entry.member_id)
                        return next
                      })
                    }
                    aria-label={`Include ${nameOf(m)} in split`}
                    className="h-4 w-4 shrink-0 accent-primary"
                  />
                  <Avatar name={m.display_name} colorIndex={m.display_name.length % 4} />
                  <span className="min-w-0 flex-1 truncate font-medium text-ink">
                    {nameOf(m)}
                  </span>
                  <span className="text-sm font-semibold text-ink/70">
                    {isIn && equalTotal > 0 ? fmt(equalPerHead) : '—'}
                  </span>
                </label>
              )
            })}
          </div>
        )}

        {/* Custom mode: assign per-member amounts */}
        {splitMode === 'custom' && (
          <div className="space-y-1.5 rounded-2xl border border-primary-light bg-primary-light/10 p-3">
            {eligible.map((entry) => {
              const m = memberById(entry.member_id)
              return (
                <div
                  key={entry.member_id}
                  className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-sm"
                >
                  <Avatar name={m.display_name} colorIndex={m.display_name.length % 4} />
                  <span className="min-w-0 flex-1 truncate font-medium text-ink">
                    {nameOf(m)}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={customAmounts[entry.member_id] ?? ''}
                    onChange={(e) =>
                      setCustomAmounts((prev) => ({
                        ...prev,
                        [entry.member_id]: e.target.value,
                      }))
                    }
                    aria-label={`Amount for ${nameOf(m)}`}
                    placeholder="0.00"
                    className="w-24 rounded-lg border border-primary-light bg-white px-2 py-1.5 text-sm text-ink outline-none focus:border-primary"
                  />
                </div>
              )
            })}
            <p className="text-xs text-ink/50">
              Assign every member an amount — they must add up to the total.
            </p>
          </div>
        )}

        {/* Items mode: per-member item editors */}
        {splitMode === 'items' && (
        <div className="space-y-3">
          {memberEntries.map((entry) => {
            const m = memberById(entry.member_id)
            const memberSum = sumItems(entry.items)
            const isMe = m.user_id === myUserId
            return (
              <div
                key={entry.member_id}
                className="rounded-2xl border border-primary-light bg-primary-light/10 p-3"
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                    <Avatar name={m.display_name} colorIndex={m.display_name.length % 4} />
                    {nameOf(m)}
                    {m.role === 'pending' && (
                      <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent">
                        Pending
                      </span>
                    )}
                  </span>
                  <span className="text-sm font-bold text-ink/70">{fmt(memberSum)}</span>
                </div>
                {entry.items.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => addItem(entry.member_id)}
                    className="w-full rounded-xl border border-dashed border-primary-light bg-white px-3 py-2 text-xs font-medium text-ink/50 transition hover:border-primary hover:text-ink"
                  >
                    + Add what {isMe ? 'you' : m.display_name} ate
                  </button>
                ) : (
                  <ul className="space-y-1.5">
                    {entry.items.map((item, idx) => (
                      <li key={idx} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={item.name}
                          aria-label={`Item ${idx + 1} name for ${nameOf(m)}`}
                          placeholder="Item name"
                          onChange={(e) => setItem(entry.member_id, idx, { name: e.target.value })}
                          className={`${inputClass} !w-auto min-w-0 flex-1 !py-1.5 text-xs`}
                        />
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={item.price}
                          aria-label={`Item ${idx + 1} price for ${nameOf(m)}`}
                          placeholder="0.00"
                          onChange={(e) => setItem(entry.member_id, idx, { price: e.target.value })}
                          className={`${inputClass} !w-20 shrink-0 !py-1.5 text-xs`}
                        />
                        <button
                          type="button"
                          aria-label={`Remove item ${idx + 1} for ${nameOf(m)}`}
                          onClick={() => removeItem(entry.member_id, idx)}
                          className="shrink-0 rounded-lg p-1 text-ink/40 transition hover:bg-expense/10 hover:text-expense"
                        >
                          ×
                        </button>
                      </li>
                    ))}
                    <li>
                      <button
                        type="button"
                        onClick={() => addItem(entry.member_id)}
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        + another item
                      </button>
                    </li>
                  </ul>
                )}
                <input
                  type="text"
                  value={entry.description}
                  aria-label={`Note for ${nameOf(m)}`}
                  placeholder="Member's note (optional)"
                  onChange={(e) => setEntry(entry.member_id, { description: e.target.value })}
                  className={`${inputClass} mt-2 !py-1.5 text-xs`}
                />
              </div>
            )
          })}
        </div>
        )}

        {/* Total */}
        <div className="flex items-center justify-between rounded-2xl bg-primary px-4 py-3 text-white">
          <span className="text-sm font-medium">Total</span>
          <span className="text-lg font-bold">{fmt(total)}</span>
        </div>

        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" className="flex-1" disabled={saving || total <= 0}>
            {saving ? 'Adding…' : 'Add Expense'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
function RepaymentModal({ open, onClose, group, myUserId, onSaved }) {
  const [fromId, setFromId] = useState('')
  const [toId, setToId] = useState('')
  const [amount, setAmount] = useState('')
  const [accountId, setAccountId] = useState('')
  const [myAccounts, setMyAccounts] = useState([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const activeMembers = group.members.filter(
    (m) => m.role === 'member' || m.role === 'owner'
  )
  const myMember = group.members.find((m) => m.user_id === myUserId)
  const isOwner = group.owner_id === myUserId

  useEffect(() => {
    if (!open) return
    getAccounts().then(setMyAccounts).catch(() => setMyAccounts([]))
  }, [open])

  // Owner: declares who paid whom (any direction). Members: declare their
  // own payment — "from" is fixed to themselves.
  const fromOptions = isOwner ? activeMembers : activeMembers.filter((m) => m.id === myMember?.id)

  async function submit(e) {
    e.preventDefault()
    setError('')
    const amountNumber = Number(amount)
    if (!fromId) {
      setError('Please choose who paid.')
      return
    }
    if (!toId) {
      setError('Please choose who received the payment.')
      return
    }
    if (fromId === toId) {
      setError('Payer and receiver must be different members.')
      return
    }
    if (!amount || Number.isNaN(amountNumber) || amountNumber <= 0) {
      setError('Please enter a valid amount.')
      return
    }
    setSaving(true)
    try {
      await addRepayment(group.id, {
        fromMemberId: fromId,
        toMemberId: toId,
        amount: amountNumber,
        account_id: accountId || null,
      })
      setFromId('')
      setToId('')
      setAmount('')
      setError('')
      onClose()
      onSaved?.()
    } catch (err) {
      setError(err.message ?? 'Could not record the repayment.')
    } finally {
      setSaving(false)
    }
  }

  const inputClass =
    'w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'
  const nameOf = (m) => (m.user_id === myUserId ? 'You' : m.display_name)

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
        <div>
          <label htmlFor="rep-from" className="mb-1 block text-sm font-medium text-ink/80">
            {isOwner
              ? 'From (who paid back)'
              : 'From (you — declaring your own payment)'}
          </label>
          <select
            id="rep-from"
            value={fromId}
            onChange={(e) => setFromId(e.target.value)}
            disabled={!isOwner}
            className={inputClass}
          >
            <option value="">Choose member</option>
            {fromOptions.map((m) => (
              <option key={m.id} value={m.id}>
                {nameOf(m)}
              </option>
            ))}
          </select>
          {!isOwner && (
            <p className="mt-1 text-xs text-ink/50">
              You can only declare payments you made yourself.
            </p>
          )}
        </div>
        <div>
          <label htmlFor="rep-to" className="mb-1 block text-sm font-medium text-ink/80">
            To (who received the payment)
          </label>
          <select
            id="rep-to"
            value={toId}
            onChange={(e) => setToId(e.target.value)}
            className={inputClass}
          >
            <option value="">Choose member</option>
            {activeMembers.map((m) => (
              <option key={m.id} value={m.id}>
                {nameOf(m)}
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
        <div>
          <label htmlFor="rep-account" className="mb-1 block text-sm font-medium text-ink/80">
            Paid from (your account)
          </label>
          <select
            id="rep-account"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className={inputClass}
          >
            <option value="">Choose account</option>
            {myAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-ink/50">
            The repayment is recorded in your personal history as an expense
            from this account.
          </p>
        </div>
        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" className="flex-1" disabled={saving}>
            {saving ? 'Recording…' : 'Record Repayment'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/* ---------------- Add members modal ---------------- */

/**
 * Owner adds members directly (MVP - no invitation flow). Registered
 * friends come from the friends tables; external members are typed by
 * display name and participate in splits like anyone else.
 */
function AddMembersModal({ open, onClose, group, friends, onSaved }) {
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [externalInput, setExternalInput] = useState('')

  // Invitation state per friend (owned by the service, reloaded via onSaved)
  const [inviting, setInviting] = useState(null)

  // Declined members CAN be re-invited (new invitation row); only active
  // members disappear from the picker.
  const activeUserIds = new Set(
    group.members.filter((m) => m.role !== 'declined').map((m) => m.user_id)
  )
  const candidates = friends.filter((f) => !activeUserIds.has(f.user_id))

  async function invite(f) {
    setError('')
    setInviting(f.user_id)
    try {
      await inviteMember(group.id, f.user_id)
      onSaved?.()
    } catch (err) {
      setError(err.message ?? 'Could not send the invitation.')
    } finally {
      setInviting(null)
    }
  }

  async function cancelInvite(invitation) {
    setError('')
    try {
      await cancelInvitation(invitation.id)
      onSaved?.()
    } catch (err) {
      setError(err.message ?? 'Could not cancel the invitation.')
    }
  }

  async function addExternal(e) {
    e.preventDefault()
    setError('')
    const externalNames = externalInput
      .split(',')
      .map((n) => n.trim())
      .filter(Boolean)
    if (externalNames.length === 0) {
      setError('Type at least one name.')
      return
    }
    setSaving(true)
    try {
      await addMembers(group.id, { externalNames })
      setExternalInput('')
      onClose()
      onSaved?.()
    } catch (err) {
      setError(err.message ?? 'Could not add members.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Invite Members" maxWidth="max-w-md">
      <div className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-expense/30 bg-expense/10 px-3 py-2 text-sm text-expense"
          >
            {error}
          </div>
        )}
        <div>
          <p className="mb-1 text-sm font-medium text-ink/80">
            Invite friends <span className="text-ink/50">(they accept from their Groups page)</span>
          </p>
          {candidates.length === 0 ? (
            <p className="rounded-xl bg-primary-light/10 px-3 py-2 text-xs text-ink/50">
              All your friends are already members or invited.
            </p>
          ) : (
            <ul className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-primary-light bg-primary-light/10 p-2">
              {candidates.map((f) => {
                const pending = (group.invitations ?? []).find(
                  (i) => i.to_user === f.user_id && i.status === 'sent'
                )
                return (
                  <li
                    key={f.user_id}
                    className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-sm"
                  >
                    <Avatar name={f.full_name} colorIndex={f.full_name.length % 4} />
                    <span className="min-w-0 flex-1 truncate">{f.full_name}</span>
                    {pending ? (
                      <button
                        type="button"
                        aria-label={`Cancel invitation for ${f.full_name}`}
                        onClick={() => cancelInvite(pending)}
                        className="shrink-0 rounded-full border border-expense/40 px-3 py-1 text-xs font-semibold text-expense transition hover:bg-expense/10"
                      >
                        Cancel
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={inviting === f.user_id}
                        onClick={() => invite(f)}
                        className="shrink-0 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-white transition hover:bg-primary/90 disabled:opacity-50"
                      >
                        {inviting === f.user_id ? 'Sending…' : 'Invite'}
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {/* External members skip invitations — added directly by name */}
        <form onSubmit={addExternal} className="space-y-2">
          <div>
            <label htmlFor="add-external" className="mb-1 block text-sm font-medium text-ink/80">
              Not using the app? <span className="text-ink/50">(added directly)</span>
            </label>
            <input
              id="add-external"
              type="text"
              value={externalInput}
              onChange={(e) => setExternalInput(e.target.value)}
              placeholder="Names separated by commas, e.g. Ah Chong, Mei Ling"
              className="w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <p className="mt-1 text-xs text-ink/50">
              They join by name and share splits like everyone else.
            </p>
          </div>
          <div className="flex gap-2 pt-1">
            <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
              Done
            </Button>
            <Button type="submit" className="flex-1" disabled={saving}>
              {saving ? 'Adding…' : 'Add Guests'}
            </Button>
          </div>
        </form>
      </div>
    </Modal>
  )
}

/* ---------------- Page ---------------- */

export default function GroupDetails() {
  const { id } = useParams()
  const { user } = useAuth()
  const myUserId = user?.id
  const { group, loading, error, reload } = useGroup(id)
  const [friends, setFriends] = useState([])
  const [expenseModalOpen, setExpenseModalOpen] = useState(false)
  const [repayModalOpen, setRepayModalOpen] = useState(false)
  const [memberModalOpen, setMemberModalOpen] = useState(false)
  const [deleting, setDeleting] = useState(null)
  const [confirmingClose, setConfirmingClose] = useState(false)
  const [expensePage, setExpensePage] = useState(1)
  const [repaymentPage, setRepaymentPage] = useState(1)
  const fab = useFab()

  useEffect(() => {
    getFriendOptions()
      .then(setFriends)
      .catch(() => setFriends([]))
  }, [])

  const isClosed = group?.status === 'closed'
  const isOwner = group?.owner_id === myUserId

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
      content: (
        <AddExpenseModal
          onClose={() => setExpenseModalOpen(false)}
          group={group}
          myUserId={myUserId}
          onSaved={reload}
        />
      ),
    })
    return () => fab?.setAction(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group?.id, group?.status, group?.members.length, myUserId, reload])

  const settlements = useMemo(
    () => (group ? suggestSettlements(group.members) : []),
    [group]
  )

  if (loading) {
    return (
      <MainLayout title="Group Details">
        <div className="mx-auto max-w-2xl">
          <p className="rounded-card border border-primary-light/60 bg-white p-10 text-center text-sm text-ink/50">
            Loading group…
          </p>
        </div>
      </MainLayout>
    )
  }
  if (error || !group) {
    return (
      <MainLayout title="Group Details">
        <div className="mx-auto max-w-2xl">
          <p className="rounded-card border border-expense/30 bg-expense/10 p-10 text-center text-sm text-expense">
            {error || 'Group not found.'}
          </p>
        </div>
      </MainLayout>
    )
  }

  const me = group.members.find((m) => m.user_id === myUserId)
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
        <div className="rounded-card bg-linear-to-r from-primary to-primary/70 p-5 text-white shadow-[0_12px_32px_rgba(62,54,176,0.35)]">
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
              Members ({group.members.length})
            </h2>
            {!isClosed && (
              <Button size="sm" variant="secondary" onClick={() => setMemberModalOpen(true)}>
                <Plus size={14} />
                Add
              </Button>
            )}
          </div>
          <ul className="divide-y divide-primary-light/40">
            {group.members.map((m) => {
              const isExternal = m.is_external
              return (
                <li key={m.id} className="flex items-center gap-3 px-4 py-3">
                  <Avatar name={m.display_name} colorIndex={m.display_name.length % 4} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">
                      {m.user_id === myUserId ? 'You' : m.display_name}
                      {m.role === 'owner' && (
                        <span className="ml-2 rounded-full bg-periwinkle/60 px-2 py-0.5 text-[10px] font-semibold text-ink/70">
                          Owner
                        </span>
                      )}
                      {m.role === 'pending' && (
                        <span className="ml-2 rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent">
                          Pending
                        </span>
                      )}
                      {m.role === 'declined' && (
                        <span className="ml-2 rounded-full bg-ink/10 px-2 py-0.5 text-[10px] font-semibold text-ink/60">
                          Declined
                        </span>
                      )}
                      {isExternal && (
                        <span className="ml-2 rounded-full bg-ink/10 px-2 py-0.5 text-[10px] font-semibold text-ink/60">
                          Guest
                        </span>
                      )}
                    </p>
                  </div>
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
                  {isOwner && !isClosed && m.role !== 'owner' && (
                    <button
                      type="button"
                      aria-label={`Remove ${m.display_name}`}
                      onClick={async () => {
                        try {
                          await removeMember(group.id, m.id)
                          reload()
                        } catch {
                          /* member stays visible on failure */
                        }
                      }}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink/40 transition hover:bg-expense/10 hover:text-expense"
                    >
                      <X size={15} />
                    </button>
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
                          <Avatar name={s.from.display_name} colorIndex={s.from.display_name.length % 4} />
                          <span className="max-w-24 truncate font-medium text-ink sm:max-w-none sm:flex-1">
                            {s.from.user_id === myUserId ? 'You' : s.from.display_name}
                          </span>
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center sm:px-4 sm:text-left">
                        <span className="flex flex-col items-center gap-1 sm:flex-row sm:items-center sm:gap-2">
                          <Avatar name={s.to.display_name} colorIndex={s.to.display_name.length % 4} />
                          <span className="max-w-24 truncate font-medium text-ink sm:max-w-none sm:flex-1">
                            {s.to.user_id === myUserId ? 'You' : s.to.display_name}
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
                  const myMemberRow = group.members.find((m) => m.user_id === myUserId)
                  const myShare = myMemberRow
                    ? expense.splits.find((s) => s.member_id === myMemberRow.id)
                    : null
                  return (
                    <li key={expense.id} className="px-4 py-3">
                      <div className="flex items-start gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-ink">
                            {expense.title ?? expense.description}
                          </p>
                          <p className="text-xs text-ink/50">
                            {expense.payer?.user_id === myUserId ? 'You' : expense.payer_name} paid ·{' '}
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
                            aria-label={`Delete expense ${expense.title ?? expense.description}`}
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
                          .map((s) => `${s.user_id === myUserId ? 'you' : s.full_name} ${formatCurrency(Number(s.amount))}`)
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
                      className="flex min-w-76 items-center gap-2 px-4 py-3 text-sm"
                    >
                      <Check size={16} className="shrink-0 text-income" />
                      <span className="min-w-0 flex-1 text-ink">
                        {r.from_id === me?.id ? 'You' : r.from_name} paid{' '}
                        {r.to_id === me?.id ? 'you' : r.to_name}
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
          myUserId={myUserId}
          onSaved={reload}
        />
        <RepaymentModal
          open={repayModalOpen}
          onClose={() => setRepayModalOpen(false)}
          group={group}
          myUserId={myUserId}
          onSaved={reload}
        />
        <AddMembersModal
          open={memberModalOpen}
          onClose={() => setMemberModalOpen(false)}
          group={group}
          friends={friends}
          onSaved={reload}
        />

        {/* Group lifecycle: owner only. Close (settled groups only) /
            Reactivate. Members see nothing here. */}
        {isOwner && (
          <section aria-label="Group lifecycle" className="pt-2">
            {isClosed ? (
              <div className="rounded-card border border-primary-light/60 bg-white p-5 text-center shadow-card">
                <p className="text-sm text-ink/60">
                  This group is closed. Its history stays available to every
                  member.
                </p>
                <Button
                  variant="secondary"
                  className="mt-3 w-full"
                  onClick={async () => {
                    await reactivateGroup(group.id)
                    reload()
                  }}
                >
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
                  <div className="rounded-card border border-primary-light/60 bg-white p-5 text-center shadow-card">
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
          onConfirm={async () => {
            try {
              await closeGroup(group.id)
            } finally {
              setConfirmingClose(false)
              reload()
            }
          }}
          onClose={() => setConfirmingClose(false)}
        />

        <ConfirmDialog
          open={!!deleting}
          title="Delete this expense?"
          message={`"${deletingExpense?.title ?? deletingExpense?.description ?? ''}" (${formatCurrency(
            Number(deletingExpense?.amount ?? 0)
          )}) will be removed and everyone's balance in this group will be recalculated. This cannot be undone.`}
          confirmLabel="Delete Expense"
          onConfirm={async () => {
            try {
              await deleteGroupExpense(deleting)
            } finally {
              setDeleting(null)
              reload()
            }
          }}
          onClose={() => setDeleting(null)}
        />
      </div>
    </MainLayout>
  )
}
