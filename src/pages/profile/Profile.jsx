/**
 * Profile page — the user's own profile plus their posting history.
 * Renders from the profiles schema (id, full_name, avatar_url,
 * created_at) plus demo-derived stats. The My Posts section lists every
 * post authored by the current user (from postStore) with search, filter
 * chips, sorting, pagination and edit/delete via ConfirmDialog.
 * Backend phase swaps the stores for Supabase queries.
 */
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  CalendarDays,
  Check,
  Heart,
  Lock,
  MessageCircle,
  Plus,
  Pencil,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'

/** Current time as a datetime-local input value in the browser's
    timezone (toISOString alone would give UTC — hours off for +08:00). */
function nowLocalInput() {
  const d = new Date()
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 16)
}
import Modal from '../../components/common/Modal'
import ConfirmDialog from '../../components/common/ConfirmDialog'
import Pagination from '../../components/common/Pagination'
import Dropdown from '../../components/common/Dropdown'
import Button from '../../components/common/Button'
import { Avatar } from '../../components/common/Navbar'
import { useAuth } from '../../contexts/AuthContext'
import profile from '../../data/mock/profile.json'
import { getAccounts, updateAccount as updateAccountApi, addAccount as addAccountApi, deleteAccount as deleteAccountApi, computeBalances } from '../../services/accountService'
import { getTransactions, addTransaction as addTransactionApi, getCategories } from '../../services/expenseService'

/** Looks up a global category id by name, scoped to the transaction type. */
async function findCategoryId(name, transactionType) {
  const cats = await getCategories()
  const match = cats.find(
    (c) => c.name === name && c.transaction_type === transactionType
  )
  if (!match) throw new Error(`Missing "${name}" category in the database.`)
  return match.id
}
import categories from '../../data/mock/categories.json'
import { mockTransactions as transactions } from '../../data/mock'
import {
  getPosts,
  subscribe,
  updatePost,
  deletePost,
  myPosts,
  MY_ID,
} from '../../data/mock/postStore'
import {
  getGroups,
  subscribe as subscribeGroups,
} from '../../data/mock/groupStore'
import friendsData from '../../data/mock/friends.json'
import { formatCurrency } from '../../utils/formatCurrency'

const ME = profile[0]

const POSTS_PER_PAGE = 5

const POST_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'attached', label: 'With transaction' },
  { value: 'hidden', label: 'Hidden amounts' },
]

const SORTS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'liked', label: 'Most liked' },
]

/** Account balance math shared with the Dashboard (opening ± deltas).
    `txs` is the user's real Supabase transactions; falls back to the
    mock store only while nothing is loaded. */
function currentBalance(account, balances) {
  return balances?.[account.id] ?? Number(account.opening_balance)
}

/** Edit form — the shared composer pattern with `initial` prefill. The
    currently attached transaction is pinned above the options so it
    stays visible even outside the recent 5. */
function EditPostModal({ open, onClose, initial, onSave, accounts }) {
  const MY_EXPENSES = transactions
    .filter((t) => t.transaction_type === 'expense')
    .sort((a, b) => new Date(b.transaction_date) - new Date(a.transaction_date))
    .map((t) => ({
      ...t,
      category_name: categories.find((c) => c.id === t.category_id)?.name ?? 'Uncategorised',
      account_name:
        (accounts ?? []).find((a) => a.id === t.account_id)?.name ?? '—',
    }))

  const [content, setContent] = useState(initial?.content ?? '')
  const [attachedId, setAttachedId] = useState(initial?.transaction_id ?? '')
  const [hideAmount, setHideAmount] = useState(initial?.hide_amount ?? false)
  const [txQuery, setTxQuery] = useState('')

  const attachOptions = txQuery.trim()
    ? MY_EXPENSES.filter(
        (t) =>
          t.description.toLowerCase().includes(txQuery.trim().toLowerCase()) ||
          t.category_name.toLowerCase().includes(txQuery.trim().toLowerCase())
      )
    : MY_EXPENSES.slice(0, 5)

  const attachedInitial = MY_EXPENSES.find((t) => t.id === initial?.transaction_id)
  const attached = MY_EXPENSES.find((t) => t.id === attachedId)

  function submit(e) {
    e.preventDefault()
    if (!content.trim()) return
    onSave({
      content: content.trim(),
      transactionId: attached?.id ?? null,
      hideAmount: !!attached && hideAmount,
      amount: attached ? attached.amount : null,
    })
    onClose()
  }

  const inputClass =
    'w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'

  return (
    <Modal open={open} onClose={onClose} title="Edit Post" maxWidth="max-w-md">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="edit-post-content" className="mb-1 block text-sm font-medium text-ink/80">
            What's on your mind?
          </label>
          <textarea
            id="edit-post-content"
            rows={4}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className={`${inputClass} resize-none`}
          />
        </div>

        <div>
          <p id="edit-post-transaction-label" className="mb-1 text-sm font-medium text-ink/80">
            Attach a transaction (optional)
          </p>
          <div
            role="group"
            aria-labelledby="edit-post-transaction-label"
            className="space-y-2 rounded-2xl border border-primary-light bg-primary-light/10 p-3"
          >
            <div className="relative">
              <Search
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/40"
              />
              <input
                type="search"
                value={txQuery}
                onChange={(e) => setTxQuery(e.target.value)}
                placeholder="Search all transactions..."
                aria-label="Search transactions to attach"
                className="w-full rounded-full border border-primary-light bg-white py-2 pl-9 pr-4 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary"
              />
            </div>

            <ul aria-label="Transactions to attach" className="max-h-44 space-y-1 overflow-y-auto">
              {attachedInitial && attachedInitial.id !== attached?.id && (
                <li>
                  <button
                    type="button"
                    onClick={() => setAttachedId(attachedInitial.id)}
                    className="flex w-full items-center gap-2 rounded-xl border border-primary/30 bg-periwinkle/40 px-3 py-2 text-left text-sm transition hover:bg-periwinkle/60"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-ink">
                        {attachedInitial.description}
                      </span>
                      <span className="block truncate text-xs text-ink/50">
                        Currently attached · {attachedInitial.category_name}
                      </span>
                    </span>
                    <span className="font-semibold text-expense">
                      {formatCurrency(Number(attachedInitial.amount))}
                    </span>
                  </button>
                </li>
              )}
              {attachOptions.map((t) => {
                const selected = t.id === attachedId
                return (
                  <li key={t.id}>
                    <button
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setAttachedId(selected ? '' : t.id)
                        setHideAmount(false)
                      }}
                      className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm transition ${
                        selected
                          ? 'bg-primary text-white'
                          : 'bg-white text-ink hover:bg-primary-light/30'
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{t.description}</span>
                        <span
                          className={`block truncate text-xs ${
                            selected ? 'text-white/70' : 'text-ink/50'
                          }`}
                        >
                          {t.category_name} · {t.account_name}
                        </span>
                      </span>
                      <span className={`font-semibold ${selected ? '' : 'text-expense'}`}>
                        {formatCurrency(Number(t.amount))}
                      </span>
                      {selected && <Check size={16} className="shrink-0" />}
                    </button>
                  </li>
                )
              })}
              {attachOptions.length === 0 && (
                <li className="px-3 py-4 text-center text-sm text-ink/50">
                  No transactions match your search.
                </li>
              )}
            </ul>
          </div>
        </div>

        {attached && (
          <label className="flex items-center gap-2 rounded-xl bg-primary-light/20 px-3 py-2 text-sm text-ink/80">
            <input
              type="checkbox"
              checked={hideAmount}
              onChange={(e) => setHideAmount(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            Hide the amount from friends
          </label>
        )}

        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" className="flex-1" disabled={!content.trim()}>
            Save Changes
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** Compact "My Posts" row — expands inline to read the full content. */
function MyPostRow({ post, onEdit, onDelete }) {
  const [expanded, setExpanded] = useState(false)
  const date = new Date(post.created_at).toLocaleDateString('en-MY', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
  const metaParts = [
    post.transaction_id && !post.hide_amount
      ? `attached ${formatCurrency(Number(post.amount))}`
      : null,
    post.transaction_id && post.hide_amount ? 'amount hidden' : null,
    !post.transaction_id ? 'text only' : null,
  ].filter(Boolean)

  return (
    <li className="px-4 py-3 transition hover:bg-primary-light/15">
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-label={`Toggle post from ${date}`}
          className="min-w-0 flex-1 text-left"
        >
          <p
            className={
              expanded ? 'text-sm leading-relaxed text-ink' : 'truncate text-sm text-ink'
            }
          >
            {post.content}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink/50">
            <span>{date}</span>
            <span aria-hidden="true">·</span>
            {post.transaction_id && post.hide_amount && (
              <Lock size={11} className="shrink-0" />
            )}
            <span>{metaParts.join(' · ')}</span>
            <span aria-hidden="true">·</span>
            <span className="flex items-center gap-1">
              <Heart size={11} /> {post.like_count}
            </span>
            <span className="flex items-center gap-1">
              <MessageCircle size={11} /> {post.comment_count}
            </span>
          </p>
        </button>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            aria-label="Edit post"
            onClick={onEdit}
            className="flex h-8 w-8 items-center justify-center rounded-full text-ink/40 transition hover:bg-primary-light/30 hover:text-primary"
          >
            <Pencil size={15} />
          </button>
          <button
            type="button"
            aria-label="Delete post"
            onClick={onDelete}
            className="flex h-8 w-8 items-center justify-center rounded-full text-ink/40 transition hover:bg-expense/10 hover:text-expense"
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>
    </li>
  )
}

/** Read-only public profile card — wired to post authors and group
    members in the Phase 9 polish pass. */
export function PublicProfileCard({ name, memberSince }) {
  return (
    <section
      aria-label={`Profile of ${name}`}
      className="rounded-card border border-primary-light/60 bg-white p-5 shadow-card"
    >
      <div className="flex items-center gap-4">
        <Avatar name={name} size="lg" colorIndex={name.length % 4} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold text-ink">{name}</h2>
          <p className="flex items-center gap-1 text-xs text-ink/50">
            <CalendarDays size={12} />
            Member since {memberSince}
          </p>
        </div>
        <Button size="sm" variant="secondary">
          <Plus size={14} />
          Add Friend
        </Button>
      </div>
    </section>
  )
}

/** Add Account modal — new wallet with name, type and opening balance. */
const ACCOUNT_TYPES = [
  { value: 'cash', label: 'Cash' },
  { value: 'ewallet', label: 'E-Wallet' },
  { value: 'bank', label: 'Bank' },
]

function AddAccountModal({ open, onClose, onSaved }) {
  const [name, setName] = useState('')
  const [type, setType] = useState('cash')
  const [opening, setOpening] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setError('')
    const value = Number(opening || 0)
    if (!name.trim()) {
      setError('Please enter the account name.')
      return
    }
    if (Number.isNaN(value) || value < 0) {
      setError('Opening balance must be zero or a positive number.')
      return
    }
    setSaving(true)
    try {
      await addAccountApi({
        name: name.trim(),
        account_type: type,
        opening_balance: value.toFixed(2),
      })
      onClose()
      onSaved?.()
    } catch (err) {
      setError(err.message ?? 'Could not create the account.')
    } finally {
      setSaving(false)
    }
  }

  const inputClass =
    'w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'

  return (
    <Modal open={open} onClose={onClose} title="Add Account" maxWidth="max-w-sm">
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
          <label htmlFor="new-acct-name" className="mb-1 block text-sm font-medium text-ink/80">
            Account name
          </label>
          <input
            id="new-acct-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Touch 'n Go eWallet"
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="new-acct-type" className="mb-1 block text-sm font-medium text-ink/80">
            Type
          </label>
          <select
            id="new-acct-type"
            value={type}
            onChange={(e) => setType(e.target.value)}
            className={inputClass}
          >
            {ACCOUNT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="new-acct-opening" className="mb-1 block text-sm font-medium text-ink/80">
            Opening balance (RM)
          </label>
          <input
            id="new-acct-opening"
            type="number"
            min="0"
            step="0.01"
            value={opening}
            onChange={(e) => setOpening(e.target.value)}
            placeholder="0.00"
            className={inputClass}
          />
          <p className="mt-1 text-xs text-ink/50">
            The money you already have in this wallet right now. Your balance
            = this + income − expenses.
          </p>
        </div>
        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" className="flex-1" disabled={saving}>
            {saving ? 'Creating…' : 'Create Account'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** Edit Account modal — sets the account's opening balance (and name).
    Balances everywhere derive from opening_balance, so this is the
    honest way to seed a wallet (never fake income, which would distort
    analytics). */
function EditAccountModal({ open, onClose, account, currentBalance, onSave }) {
  const [name, setName] = useState(account?.name ?? '')
  // Round to 2 decimals — balance math accumulates binary float noise
  // (e.g. -2.6500000000000057) that must never show in a money input.
  const [targetBalance, setTargetBalance] = useState(
    currentBalance != null
      ? (Math.round(currentBalance * 100) / 100).toFixed(2)
      : ''
  )
  const [error, setError] = useState('')

  // The user enters what the wallet actually holds NOW. Any difference
  // from the tracked balance is recorded as a real adjustment transaction
  // (income if money was added, expense if removed) so the change is
  // visible in Expenses history and analytics — not silently swallowed
  // by an opening-balance edit.
  const adjustment =
    Math.round((Number(targetBalance) - (currentBalance ?? 0)) * 100) / 100

  function submit(e) {
    e.preventDefault()
    setError('')
    const target = Number(targetBalance)
    if (!name.trim()) {
      setError('Please enter the account name.')
      return
    }
    if (Number.isNaN(target) || target < 0) {
      setError('Current balance must be zero or a positive number.')
      return
    }
    onSave({ name: name.trim(), adjustment })
    onClose()
  }

  const inputClass =
    'w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'

  const fmt = (v) => formatCurrency(Number(v ?? 0))
  const diff = Math.round(
    (Number(targetBalance) - (currentBalance ?? 0)) * 100
  ) / 100

  return (
    <Modal open={open} onClose={onClose} title="Edit Account" maxWidth="max-w-sm">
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
          <label htmlFor="acct-name" className="mb-1 block text-sm font-medium text-ink/80">
            Account name
          </label>
          <input
            id="acct-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="acct-current" className="mb-1 block text-sm font-medium text-ink/80">
            Current balance (RM)
          </label>
          <input
            id="acct-current"
            type="number"
            min="0"
            step="0.01"
            value={targetBalance}
            onChange={(e) => setTargetBalance(e.target.value)}
            className={inputClass}
          />
          <p className="mt-1 text-xs text-ink/50">
            Duit Mana? thinks this account holds{' '}
            <span className="font-semibold">{fmt(currentBalance)}</span>. Enter
            what it <span className="font-semibold">actually</span> holds —
            useful when you forgot to record a transaction.{' '}
            {Number.isFinite(diff) && diff !== 0 && (
              <span className={diff > 0 ? 'text-income' : 'text-expense'}>
                We'll record a {diff > 0 ? 'RM ' + fmt(Math.abs(diff)).slice(2) + ' income' : 'RM ' + fmt(Math.abs(diff)).slice(2) + ' expense'} adjustment to fix this.
              </span>
            )}
          </p>
        </div>
        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" className="flex-1">
            Save
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export default function Profile() {
  const { logout } = useAuth()
  const navigate = useNavigate()
  const [posts, setPosts] = useState(getPosts)
  const [groups, setGroups] = useState(getGroups)
  const [editOpen, setEditOpen] = useState(false)
  const [name, setName] = useState(ME.full_name)
  const [nameError, setNameError] = useState('')
  const [displayName, setDisplayName] = useState(ME.full_name)
  const [editingPost, setEditingPost] = useState(null)
  const [deletingPost, setDeletingPost] = useState(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [sort, setSort] = useState('newest')
  const [page, setPage] = useState(1)
  const [editingAccount, setEditingAccount] = useState(null)
  const [addingAccount, setAddingAccount] = useState(false)
  const [deletingAccount, setDeletingAccount] = useState(null)
  const [privateAmounts, setPrivateAmounts] = useState(false)
  const [emailNotif, setEmailNotif] = useState(true)
  const [accounts, setAccounts] = useState([])
  const [balances, setBalances] = useState({})

  // My module's data: accounts + balances from Supabase
  async function reloadAccounts() {
    const [acctRows, txRows] = await Promise.all([
      getAccounts(),
      getTransactions(),
    ])
    setAccounts(acctRows)
    setBalances(computeBalances(acctRows, txRows))
  }

  useEffect(() => {
    let cancelled = false
    Promise.all([getAccounts(), getTransactions()])
      .then(([acctRows, txRows]) => {
        if (cancelled) return
        setAccounts(acctRows)
        setBalances(computeBalances(acctRows, txRows))
      })
      .catch(() => {
        if (!cancelled) setAccounts([])
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => subscribe(setPosts), [])
  useEffect(() => subscribeGroups(setGroups), [])

  const memberSince = new Date(ME.created_at).toLocaleDateString('en-MY', {
    month: 'long',
    year: 'numeric',
  })

  // Stats (5 tiles — includes the user's post count)
  const totalBalance = accounts.reduce(
    (total, a) => total + currentBalance(a, balances),
    0
  )
  const stats = [
    { label: 'Total Balance', value: formatCurrency(totalBalance) },
    { label: 'Transactions', value: String(transactions.length) },
    {
      label: 'Friends',
      value: String(friendsData.filter((f) => f.status === 'accepted').length),
    },
    {
      label: 'Groups',
      value: String(
        groups.filter((g) =>
          g.members.some((m) => m.user_id === MY_ID && m.status !== 'invited')
        ).length
      ),
    },
    {
      label: 'Posts',
      value: String(posts.filter((p) => p.author_id === MY_ID).length),
    },
  ]

  // My posts: search → filter → sort
  const mine = useMemo(() => {
    const query = search.trim().toLowerCase()
    return myPosts()
      .filter((p) => !query || p.content.toLowerCase().includes(query))
      .filter((p) =>
        filter === 'all'
          ? true
          : filter === 'attached'
            ? !!p.transaction_id
            : !!p.transaction_id && p.hide_amount
      )
      .sort((a, b) => {
        if (sort === 'liked') return b.like_count - a.like_count
        const diff = new Date(b.created_at) - new Date(a.created_at)
        return sort === 'oldest' ? -diff : diff
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posts, search, filter, sort])

  // Clamp during render so deletions never strand the user past the end
  const pageShown = Math.min(page, Math.max(1, Math.ceil(mine.length / POSTS_PER_PAGE)))
  const visible = mine.slice((pageShown - 1) * POSTS_PER_PAGE, pageShown * POSTS_PER_PAGE)

  function saveProfileName(e) {
    e.preventDefault()
    if (!name.trim()) {
      setNameError('Please enter your name.')
      return
    }
    setDisplayName(name.trim())
    setNameError('')
    setEditOpen(false)
  }

  function handleSavePost(data) {
    updatePost(editingPost.id, data)
    setEditingPost(null)
  }

  return (
    <MainLayout title="Profile">
      <div className="mx-auto max-w-2xl space-y-6">
        {/* A. Header hero */}
        <section
          aria-label="Profile header"
          className="overflow-hidden rounded-card bg-linear-to-r from-primary to-primary/70 p-6 text-white shadow-[0_12px_32px_rgba(62,54,176,0.35)]"
        >
          <div className="flex items-center gap-4">
            <Avatar name={displayName} size="lg" colorIndex={1} />
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-xl font-bold">{displayName}</h2>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-white/80">
                <CalendarDays size={14} />
                Member since {memberSince}
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => setEditOpen(true)}>
              <Pencil size={14} />
              Edit Profile
            </Button>
          </div>
        </section>

        {/* B. Stats strip (5 tiles) */}
        <section aria-label="Your stats" className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {stats.map((stat) => (
            <div
              key={stat.label}
              className={`rounded-2xl border border-primary-light/60 p-4 text-center ${
                stat.label === 'Total Balance' ? 'bg-periwinkle/50' : 'bg-white'
              }`}
            >
              <p className="truncate text-sm font-bold text-ink">{stat.value}</p>
              <p className="mt-0.5 text-[11px] font-medium text-ink/50">{stat.label}</p>
            </div>
          ))}
        </section>

        {/* C. My accounts */}
        <section
          aria-labelledby="accounts-heading"
          className="overflow-hidden rounded-card border border-primary-light/60 bg-white shadow-card"
        >
          <div className="flex items-center gap-2 border-b border-primary-light/50 bg-primary-light/20 px-4 py-2">
            <Wallet size={14} className="text-ink/60" />
            <h2
              id="accounts-heading"
              className="text-xs font-semibold uppercase tracking-wide text-ink/60"
            >
              My Accounts
            </h2>
          </div>
          <ul className="divide-y divide-primary-light/40">
            {accounts.map((account) => (
              <li key={account.id} className="flex items-center justify-between gap-2 px-4 py-3">
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">
                  {account.name}
                  <span className="ml-2 rounded-full bg-primary-light/40 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink/50">
                    {account.account_type}
                  </span>
                </span>
                <span className="text-sm font-bold text-ink">
                  {formatCurrency(currentBalance(account, balances))}
                </span>
                <button
                  type="button"
                  aria-label={`Edit account ${account.name}`}
                  onClick={() => setEditingAccount(account)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink/40 transition hover:bg-primary-light/30 hover:text-primary"
                >
                  <Pencil size={15} />
                </button>
                <button
                  type="button"
                  aria-label={`Delete account ${account.name}`}
                  onClick={() => setDeletingAccount(account)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink/40 transition hover:bg-expense/10 hover:text-expense"
                >
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
            {accounts.length === 0 && (
              <li className="px-4 py-6 text-center text-sm text-ink/50">
                No accounts yet — add one to start tracking.
              </li>
            )}
          </ul>
          <div className="flex gap-2 border-t border-primary-light/50 px-4 py-3">
            <Button
              variant="secondary"
              size="sm"
              className="flex-1"
              onClick={() => setAddingAccount(true)}
            >
              <Plus size={14} />
              Add Account
            </Button>
          </div>
        </section>

        {/* D. Preferences (demo — backend phase stores these) */}
        <section
          aria-labelledby="prefs-heading"
          className="rounded-card border border-primary-light/60 bg-white p-5 shadow-card"
        >
          <h2 id="prefs-heading" className="text-base font-semibold text-ink">
            Preferences
          </h2>
          <p className="mt-1 text-xs text-ink/50">
            Demo only — saving preferences arrives with the backend phase.
          </p>
          <div className="mt-4 space-y-3">
            <label className="flex items-center justify-between gap-3 rounded-2xl bg-primary-light/20 px-4 py-3">
              <span className="text-sm text-ink">
                Private amounts by default
                <span className="block text-xs text-ink/50">
                  Pre-ticks "hide amount" when sharing a post
                </span>
              </span>
              <input
                type="checkbox"
                checked={privateAmounts}
                onChange={(e) => setPrivateAmounts(e.target.checked)}
                className="h-5 w-5 accent-primary"
              />
            </label>
            <label className="flex items-center justify-between gap-3 rounded-2xl bg-primary-light/20 px-4 py-3">
              <span className="text-sm text-ink">Email notifications</span>
              <input
                type="checkbox"
                checked={emailNotif}
                onChange={(e) => setEmailNotif(e.target.checked)}
                className="h-5 w-5 accent-primary"
              />
            </label>
          </div>
        </section>

        {/* I. My Posts */}
        <section
          aria-labelledby="myposts-heading"
          className="overflow-hidden rounded-card border border-primary-light/60 bg-white shadow-card"
        >
          <div className="border-b border-primary-light/50 bg-primary-light/20 px-4 py-2">
            <h2
              id="myposts-heading"
              className="text-xs font-semibold uppercase tracking-wide text-ink/60"
            >
              My Posts ({mine.length})
            </h2>
          </div>

          {/* Search + filter chips + sort */}
          <div className="space-y-2 border-b border-primary-light/40 px-4 py-3">
            <div className="relative">
              <Search
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/40"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search my posts"
                aria-label="Search my posts"
                className="w-full rounded-full border border-primary-light/80 bg-white py-2 pl-9 pr-4 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Filter my posts"
                className="flex gap-1 rounded-full bg-primary-light/25 p-1"
              >
                {POST_FILTERS.map((f) => (
                  <button
                    key={f.value}
                    role="tab"
                    aria-selected={filter === f.value}
                    onClick={() => setFilter(f.value)}
                    className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                      filter === f.value ? 'bg-primary text-white' : 'text-ink/60 hover:text-ink'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <Dropdown
                label="Sort my posts"
                options={SORTS}
                value={sort}
                onChange={setSort}
                minWidth="0"
              />
            </div>
          </div>

          {/* Paginated compact rows */}
          {visible.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-ink/50">
              {search || filter !== 'all'
                ? 'No posts match your search or filter.'
                : 'You have not posted anything yet — share your first money win in the Community!'}
            </p>
          ) : (
            <ul className="divide-y divide-primary-light/40">
              {visible.map((post) => (
                <MyPostRow
                  key={post.id}
                  post={post}
                  onEdit={() => setEditingPost(post)}
                  onDelete={() => setDeletingPost(post.id)}
                />
              ))}
            </ul>
          )}
          <Pagination
            page={pageShown}
            totalPages={Math.ceil(mine.length / POSTS_PER_PAGE)}
            onPageChange={setPage}
            label="My posts pages"
          />
        </section>

        {/* F. Logout (mobile — desktop has the sidebar) */}
        <div className="flex justify-center md:hidden">
          <Button
            variant="danger"
            size="lg"
            onClick={async () => {
              await logout()
              navigate('/login')
            }}
          >
            Log Out
          </Button>
        </div>

        {/* Edit name modal */}
        <Modal
          open={editOpen}
          onClose={() => setEditOpen(false)}
          title="Edit Profile"
          maxWidth="max-w-sm"
        >
          <form onSubmit={saveProfileName} className="space-y-4">
            {nameError && (
              <div
                role="alert"
                className="rounded-xl border border-expense/30 bg-expense/10 px-3 py-2 text-sm text-expense"
              >
                {nameError}
              </div>
            )}
            <div>
              <label htmlFor="profile-name" className="mb-1 block text-sm font-medium text-ink/80">
                Full name
              </label>
              <input
                id="profile-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
            <p className="text-xs text-ink/50">
              Profile photos arrive with the backend phase (Supabase
              Storage) — for now your avatar shows your initials.
            </p>
            <div className="flex gap-2 pt-1">
              <Button
                type="button"
                variant="secondary"
                className="flex-1"
                onClick={() => setEditOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" className="flex-1">
                Save
              </Button>
            </div>
          </form>
        </Modal>

        {/* Edit post modal (shared composer with initial prefill) */}
        {editingPost && (
          <EditPostModal
            open
            onClose={() => setEditingPost(null)}
            initial={editingPost}
            accounts={accounts}
            onSave={handleSavePost}
          />
        )}

        {/* Edit account modal (opening balance — the honest seed) */}
        {editingAccount && (
          <EditAccountModal
            open
            onClose={() => setEditingAccount(null)}
            account={editingAccount}
            currentBalance={currentBalance(editingAccount, balances)}
            onSave={async ({ name, adjustment }) => {
              await updateAccountApi(editingAccount.id, { name })
              if (Math.abs(adjustment) >= 0.005) {
                // Record the balance correction as a real transaction so it
                // shows in Expenses history and analytics.
                const kind =
                  adjustment > 0
                    ? { type: 'income', cat: 'Side Income' }
                    : { type: 'expense', cat: 'Others' }
                await addTransactionApi({
                  transaction_type: kind.type,
                  amount: Math.abs(adjustment).toFixed(2),
                  category_id: await findCategoryId(kind.cat, kind.type),
                  account_id: editingAccount.id,
                  title: 'Balance adjustment',
                  description: '',
                  date: nowLocalInput(),
                  merchant: '',
                  items: [],
                })
              }
              await reloadAccounts()
            }}
          />
        )}

        {/* Add account modal */}
        {addingAccount && (
          <AddAccountModal
            open
            onClose={() => setAddingAccount(false)}
            onSaved={reloadAccounts}
          />
        )}

        {/* Delete account confirmation */}
        <ConfirmDialog
          open={!!deletingAccount}
          title={`Delete ${deletingAccount?.name ?? 'account'}?`}
          message="The account and all of its transactions will be permanently removed. Balances and analytics will update immediately. This cannot be undone."
          confirmLabel="Delete Account"
          onConfirm={async () => {
            try {
              await deleteAccountApi(deletingAccount.id)
            } finally {
              setDeletingAccount(null)
              await reloadAccounts()
            }
          }}
          onClose={() => setDeletingAccount(null)}
        />

        {/* Delete confirmation (app-wide destructive-action rule) */}
        <ConfirmDialog
          open={!!deletingPost}
          title="Delete this post?"
          message="Your post — together with its likes and comments — will be removed permanently. This cannot be undone."
          confirmLabel="Delete Post"
          onConfirm={() => {
            deletePost(deletingPost)
            setDeletingPost(null)
          }}
          onClose={() => setDeletingPost(null)}
        />
      </div>
    </MainLayout>
  )
}
