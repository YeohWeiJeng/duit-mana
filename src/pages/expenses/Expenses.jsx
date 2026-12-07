import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  Plus,
  ScanLine,
  Search,
  ArrowDownUp,
  ChevronDown,
  Pencil,
  X,
  Trash2,
} from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import AddTransactionModal from '../../components/common/AddTransactionModal'
import ConfirmDialog from '../../components/common/ConfirmDialog'
import Button from '../../components/common/Button'
import { useFab } from '../../components/common/FabContext'
import Dropdown from '../../components/common/Dropdown'
import { getTransactions, voidTransaction, getCategories } from '../../services/expenseService'
import { getPreferences } from '../../services/profileService'
import { useAuth } from '../../contexts/AuthContext'
import {
  getTransactionPhotos,
  getTransactionPhotoUrl,
  getPhotoCounts,
} from '../../services/transactionPhotoService'
import { formatCurrency } from '../../utils/formatCurrency'

const PERIODS = [
  { value: 'all', label: 'All Time' },
  { value: 'this-month', label: 'This Month' },
  { value: 'last-month', label: 'Last Month' },
]

const SORTS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'highest', label: 'Highest amount' },
  { value: 'lowest', label: 'Lowest amount' },
]

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'expense', label: 'Expenses' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfers' },
]

function dateLabel(iso) {
  const d = new Date(iso)
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)
  const same = (a, b) => a.toDateString() === b.toDateString()
  if (same(d, today)) return 'Today'
  if (same(d, yesterday)) return 'Yesterday'
  return d.toLocaleDateString('en-MY', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
}

function TransactionRow({ tx, onEdit, onDelete, photoCount = 0 }) {
  const [expanded, setExpanded] = useState(false)
  const [photos, setPhotos] = useState(null) // null = not loaded yet
  const [lightboxUrl, setLightboxUrl] = useState(null)
  const isIncome = tx.transaction_type === 'income'
  const isTransfer = tx.transaction_type === 'transfer'
  const time = new Date(tx.transaction_date).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  })
  const items = Array.isArray(tx.items) ? tx.items : []

  // Lazy-load the photo metadata when the row is first expanded
  const [photosError, setPhotosError] = useState(false)
  const photosLoaded = photos !== null
  useEffect(() => {
    if (!expanded || photosLoaded) return
    let cancelled = false
    getTransactionPhotos(tx.id)
      .then((rows) => {
        if (!cancelled) setPhotos(rows)
      })
      .catch((err) => {
        if (!cancelled) {
          setPhotos([])
          setPhotosError(err.message ?? 'Could not load photos.')
        }
      })
    return () => {
      cancelled = true
    }
  }, [expanded, photosLoaded, tx.id])

  const hasExtras = items.length > 0 || photoCount > 0

  const subline = isTransfer
    ? `Transfer · ${tx.account?.name ?? '—'} → ${tx.to_account?.name ?? '—'}`
    : `${tx.categories?.name ?? 'Uncategorised'} · ${
        tx.account?.name ?? '—'
      }${tx.merchant ? ` · ${tx.merchant}` : ''}`

  const title = tx.title ?? 'Transaction'
  return (
    <li className="group px-4 py-3 transition hover:bg-primary-light/15">
      <div className="flex items-start gap-3">
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
            isIncome
              ? 'bg-teal text-income'
              : isTransfer
                ? 'bg-periwinkle text-primary'
                : 'bg-primary-light text-ink'
          }`}
        >
          {(isTransfer ? 'Transfer' : tx.categories?.name ?? '—').slice(0, 2).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <p className="wrap-break-word text-sm font-medium text-ink">{title}</p>
          {tx.description && (
            <p className="mt-0.5 wrap-break-word text-xs italic text-ink/50">{tx.description}</p>
          )}
          <p className="truncate text-xs text-ink/50">{subline}</p>
        </div>
        {/* Right column: amount on top; the action buttons live UNDER the
            amount on mobile (always visible — no hover on touch) and in a
            hover-revealed side column on desktop, so nothing overlaps the
            title and no dead space appears on small screens */}
        <div className="flex shrink-0 flex-col items-end gap-1">
          <div className="text-right">
            <p
              className={`text-sm font-semibold ${
                isIncome ? 'text-income' : isTransfer ? 'text-primary' : 'text-expense'
              }`}
            >
              {isIncome ? '+' : isTransfer ? '' : '−'}
              {formatCurrency(Number(tx.amount))}
            </p>
            {Number(tx.tax_amount) > 0 && (
              <p className="text-xs text-ink/40">
                incl. RM {Number(tx.tax_amount).toFixed(2)} tax
              </p>
            )}
            <p className="text-xs text-ink/40">{time}</p>
          </div>
          {/* Mobile actions: always visible, compact */}
          <div className="flex items-center gap-1 sm:hidden">
            <button
              type="button"
              onClick={() => hasExtras && setExpanded((v) => !v)}
              aria-expanded={hasExtras ? expanded : undefined}
              aria-label={
                hasExtras
                  ? `${expanded ? 'Hide' : 'Show'} details for ${title}`
                  : `${title} has no item details`
              }
              disabled={!hasExtras}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/30 enabled:text-ink/40 enabled:active:bg-primary-light/40 disabled:cursor-default"
            >
              <ChevronDown
                size={15}
                className={`transition-transform ${expanded && hasExtras ? 'rotate-180' : ''}`}
              />
            </button>
            <button
              type="button"
              onClick={() => onEdit(tx)}
              aria-label={`Edit ${title}`}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/40 active:bg-primary-light/40"
            >
              <Pencil size={15} />
            </button>
            <button
              type="button"
              onClick={() => onDelete(tx)}
              aria-label={`Delete ${title}`}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/40 active:bg-expense/10 active:text-expense"
            >
              <Trash2 size={15} />
            </button>
          </div>
        </div>
        {/* Desktop actions: hover-revealed 3-slot column so rows with and
            without the expand chevron keep the amount right-aligned in the
            same position */}
        <div className="hidden w-26 shrink-0 items-center justify-end gap-1 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100 sm:flex">
          <button
            type="button"
            onClick={() => hasExtras && setExpanded((v) => !v)}
            aria-expanded={hasExtras ? expanded : undefined}
            aria-label={
              hasExtras
                ? `${expanded ? 'Hide' : 'Show'} details for ${title}`
                : `${title} has no item details`
            }
            disabled={!hasExtras}
            className="rounded-lg p-1.5 text-ink/30 enabled:text-ink/40 enabled:hover:bg-primary-light/40 enabled:hover:text-ink disabled:cursor-default"
          >
            <ChevronDown
              size={15}
              className={`transition-transform ${expanded && hasExtras ? 'rotate-180' : ''}`}
            />
          </button>
          <button
            type="button"
            onClick={() => onEdit(tx)}
            aria-label={`Edit ${title}`}
            className="rounded-lg p-1.5 text-ink/40 hover:bg-primary-light/40 hover:text-ink"
          >
            <Pencil size={15} />
          </button>
          <button
            type="button"
            onClick={() => onDelete(tx)}
            aria-label={`Delete ${title}`}
            className="rounded-lg p-1.5 text-ink/40 hover:bg-expense/10 hover:text-expense"
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>
      {expanded && items.length > 0 && (
        <ul
          aria-label={`Items in ${tx.title}`}
          className="mt-2 ml-0 divide-y divide-primary-light/40 rounded-xl border border-primary-light/60 bg-white sm:ml-13"
        >
          {items.map((item, i) => (
            <li
              key={`${item.name}-${i}`}
              className="flex items-center justify-between px-3 py-1.5 text-xs"
            >
              <span className="text-ink">{item.name}</span>
              <span className="font-medium text-ink/60">
                {formatCurrency(Number(item.price))}
              </span>
            </li>
          ))}
        </ul>
      )}
      {expanded && photosError && (
        <p className="mt-2 ml-0 rounded-xl border border-expense/30 bg-expense/10 px-3 py-2 text-xs text-expense sm:ml-13">
          Could not load photos: {photosError}
        </p>
      )}
      {expanded && photos === null && photoCount > 0 && (
        <div className="mt-2 ml-0 h-20 w-20 animate-pulse rounded-xl bg-primary-light/30 sm:ml-13" />
      )}
      {expanded && photos !== null && photos.length > 0 && (
        <div
          aria-label={`Photos for ${tx.title}`}
          className="mt-2 ml-0 flex flex-wrap gap-2 sm:ml-13"
        >
          {photos.map((p) => (
            <GalleryPhoto
              key={p.id}
              path={p.storage_path}
              label={`Photo for ${tx.title}`}
              onOpen={(url) => setLightboxUrl(url)}
            />
          ))}
        </div>
      )}
      {lightboxUrl && (
        <PhotoLightbox
          url={lightboxUrl}
          label={`Photo for ${tx.title}`}
          onClose={() => setLightboxUrl(null)}
        />
      )}
    </li>
  )
}

/** Loads and renders one private photo via its signed URL. */
function GalleryPhoto({ path, label, onOpen }) {
  const [url, setUrl] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    getTransactionPhotoUrl(path).then((signed) => {
      if (!cancelled) {
        if (signed) setUrl(signed)
        else setFailed(true)
      }
    })
    return () => {
      cancelled = true
    }
  }, [path])

  if (failed) {
    return (
      <div className="flex h-20 w-20 items-center justify-center rounded-xl border border-primary-light/60 bg-primary-light/10 text-[10px] text-ink/40">
        Unavailable
      </div>
    )
  }
  if (!url) {
    return (
      <div className="h-20 w-20 animate-pulse rounded-xl bg-primary-light/30" />
    )
  }
  return (
    <button
      type="button"
      onClick={() => onOpen?.(url)}
      aria-label={`View photo full size: ${label}`}
      className="group/photo relative overflow-hidden rounded-xl border border-primary-light/60 transition hover:border-primary"
    >
      <img
        src={url}
        alt={label}
        className="h-20 w-20 object-cover transition-transform group-hover/photo:scale-105"
      />
    </button>
  )
}

/** Full-screen lightbox for a photo. Click anywhere or press Escape to close. */
function PhotoLightbox({ url, label, onClose }) {
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') onClose?.()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  if (!url) return null

  return (
    <div
      role="dialog"
      aria-label={label}
      onClick={onClose}
      className="fixed inset-0 z-60 flex items-center justify-center bg-ink/80 p-6 backdrop-blur-sm"
    >
      <img
        src={url}
        alt={label}
        className="max-h-[90vh] max-w-full rounded-2xl object-contain shadow-[0_24px_64px_rgba(0,0,0,0.5)]"
      />
      <button
        type="button"
        aria-label="Close photo view"
        onClick={onClose}
        className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/30"
      >
        <X size={20} />
      </button>
    </div>
  )
}

function startOfDay(dateStr) {
  const d = new Date(dateStr)
  d.setHours(0, 0, 0, 0)
  return d
}
function endOfDay(dateStr) {
  const d = new Date(dateStr)
  d.setHours(23, 59, 59, 999)
  return d
}

export default function Expenses() {
  const { profile } = useAuth()
  const [transactions, setTransactions] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [filter, setFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [categories, setCategories] = useState([])
  const [search, setSearch] = useState('')
  const [modalOpenState, setModalOpen] = useState(false)
  const [photoCounts, setPhotoCounts] = useState(new Map())
  const [editingTx, setEditingTx] = useState(null)
  const [deletingTx, setDeletingTx] = useState(null)
  const [sort, setSort] = useState('newest')
  // Default period from the user's saved preference (fallback: All Time);
  // only meaningful for valid values, anything else stays 'all'.
  const [period, setPeriod] = useState(() => {
    const saved = getPreferences(profile).default_expenses_period
    return ['all', 'this-month', 'last-month'].includes(saved) ? saved : 'all'
  })
  const [rangeStart, setRangeStart] = useState('')
  const [rangeEnd, setRangeEnd] = useState('')
  const rangeActive = rangeStart !== '' && rangeEnd !== ''
  const fab = useFab()
  const location = useLocation()
  const navigate = useNavigate()

  const prefill = location.state?.prefill
  const modalOpen = modalOpenState || !!prefill
  function closeModal() {
    setModalOpen(false)
    setEditingTx(null)
    if (prefill) navigate('.', { replace: true, state: null })
  }

  const load = useCallback(() => {
    let cancelled = false
    getTransactions()
      .then(async (rows) => {
        if (cancelled) return
        setTransactions(rows)
        setLoadError('')
        // Photo counts per transaction: decides which rows can expand
        try {
          setPhotoCounts(
            await getPhotoCounts(rows.map((r) => r.id))
          )
        } catch {
          /* non-fatal: rows just won't show photo chevrons */
        }
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err.message ?? 'Could not load transactions.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    getCategories()
      .then(setCategories)
      .catch(() => setCategories([]))
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const cancelLoad = load()
    return cancelLoad
  }, [load])

  // Register the Add Transaction modal as this page's mobile FAB action
  useEffect(() => {
    if (!editingTx) {
      fab?.setAction({
        label: 'Add Transaction',
        content: (
          <AddTransactionModal
            onClose={closeModal}
            initial={prefill}
            onSaved={load}
          />
        ),
      })
    }
    return () => fab?.setAction(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill, editingTx, load])

  function openEdit(tx) {
    fab?.setAction(null)
    setEditingTx(tx)
  }

  async function confirmDelete() {
    if (!deletingTx) return
    try {
      await voidTransaction(deletingTx.id)
      setDeletingTx(null)
      load()
    } catch (err) {
      setLoadError(err.message ?? 'Could not delete the transaction.')
      setDeletingTx(null)
    }
  }

  const periodFiltered = useMemo(() => {
    if (rangeActive) {
      const from = startOfDay(rangeStart)
      const to = endOfDay(rangeEnd)
      return transactions.filter((t) => {
        const d = new Date(t.transaction_date)
        return d >= from && d <= to
      })
    }
    if (period === 'all') return transactions
    const now = new Date()
    const offset = period === 'last-month' ? -1 : 0
    const from = new Date(now.getFullYear(), now.getMonth() + offset, 1)
    const to = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1)
    return transactions.filter((t) => {
      const d = new Date(t.transaction_date)
      return d >= from && d < to
    })
  }, [transactions, period, rangeStart, rangeEnd, rangeActive])

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    const result = periodFiltered
      .filter((t) => filter === 'all' || t.transaction_type === filter)
      .filter(
        (t) =>
          categoryFilter === 'all' ||
          (categoryFilter === 'uncategorised' && !t.category_id) ||
          String(t.category_id) === categoryFilter
      )
      .filter(
        (t) =>
          !query ||
          (t.title ?? '').toLowerCase().includes(query) ||
          (t.description ?? '').toLowerCase().includes(query) ||
          (t.merchant ?? '').toLowerCase().includes(query)
      )
    if (sort === 'highest' || sort === 'lowest') {
      return [...result].sort((a, b) =>
        sort === 'highest'
          ? Number(b.amount) - Number(a.amount)
          : Number(a.amount) - Number(b.amount)
      )
    }
    return [...result].sort(
      (a, b) => new Date(b.transaction_date) - new Date(a.transaction_date)
    )
  }, [periodFiltered, filter, categoryFilter, search, sort])

  const groups = useMemo(() => {
    if (sort === 'highest' || sort === 'lowest') return null
    const byDay = new Map()
    for (const tx of filtered) {
      const label = dateLabel(tx.transaction_date)
      if (!byDay.has(label)) byDay.set(label, [])
      byDay.get(label).push(tx)
    }
    return [...byDay.entries()]
  }, [filtered, sort])

  const rowProps = { onEdit: openEdit, onDelete: setDeletingTx }

  return (
    <MainLayout title="Expenses">
      <div className="mx-auto max-w-4xl space-y-4">
        {/* Toolbar: search + filter chips + desktop add button */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/40"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, comment or merchant"
              aria-label="Search transactions"
              className="w-full rounded-full border border-primary-light/80 bg-white py-2 pl-9 pr-4 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary"
            />
          </div>
          <div
            role="tablist"
            aria-label="Filter by transaction type"
            className="grid w-full grid-cols-4 gap-1 rounded-full bg-white p-1 shadow-[0_4px_12px_rgba(17,17,17,0.06)] sm:inline-flex sm:w-auto"
          >
            {FILTERS.map((f) => (
              <button
                key={f.value}
                role="tab"
                aria-selected={filter === f.value}
                onClick={() => setFilter(f.value)}
                className={`whitespace-nowrap rounded-full px-3 py-1.5 text-center text-sm font-medium transition sm:text-left ${
                  filter === f.value
                    ? 'bg-primary text-white'
                    : 'text-ink/60 hover:text-ink'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <Button className="hidden md:inline-flex" onClick={() => setModalOpen(true)}>
            <Plus size={18} />
            Add Transaction
          </Button>
          <Button variant="secondary" onClick={() => navigate('/expenses/scan')}>
            <ScanLine size={18} />
            Scan Receipt
          </Button>
        </div>

        {/* Filter bar: row 1 = period tabs + category/sort dropdowns;
            row 2 = custom range with clear action */}
        <div className="rounded-2xl border border-primary-light/60 bg-white px-4 py-3 shadow-[0_4px_12px_rgba(17,17,17,0.06)]">
          {/* Row 1: period chips (left) + category/sort dropdowns (right) */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div
              role="tablist"
              aria-label="Filter by period"
              className="grid w-full grid-cols-3 gap-1 rounded-full bg-primary-light/25 p-1 sm:inline-flex sm:w-auto"
            >
              {PERIODS.map((p) => (
                <button
                  key={p.value}
                  role="tab"
                  aria-selected={!rangeActive && period === p.value}
                  onClick={() => {
                    setPeriod(p.value)
                    setRangeStart('')
                    setRangeEnd('')
                  }}
                  className={`whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition ${
                    !rangeActive && period === p.value
                      ? 'bg-primary text-white'
                      : 'text-ink/60 hover:text-ink'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="flex w-full items-center gap-2 sm:w-auto">
              <Dropdown
                label="Filter by category"
                groups={[
                  { label: 'All', options: [{ value: 'all', label: 'All Categories' }] },
                  {
                    label: 'Expense',
                    options: categories
                      .filter(
                        (c) =>
                          c.transaction_type === 'expense' &&
                          (filter === 'all' || filter === 'expense'),
                      )
                      .map((c) => ({ value: String(c.id), label: c.name })),
                  },
                  {
                    label: 'Income',
                    options: categories
                      .filter(
                        (c) =>
                          c.transaction_type === 'income' &&
                          (filter === 'all' || filter === 'income'),
                      )
                      .map((c) => ({ value: String(c.id), label: c.name })),
                  },
                ]}
                value={categoryFilter}
                onChange={setCategoryFilter}
                minWidth="10rem"
                buttonClassName="flex-1 w-full sm:w-40 sm:flex-none"
                align="right"
              />
              <Dropdown
                label="Sort transactions"
                options={SORTS}
                value={sort}
                onChange={setSort}
                minWidth="10rem"
                buttonClassName="flex-1 w-full sm:w-40 sm:flex-none"
                align="right"
              />
            </div>
          </div>

          {/* Row 2: custom range — compact inputs with a dash separator
              and a clear button that appears only when a range is set */}
          <div className="mt-3 border-t border-primary-light/40 pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0 text-xs font-medium text-ink/50">
                Custom range
              </span>
              {rangeActive && (
                <button
                  type="button"
                  onClick={() => {
                    setRangeStart('')
                    setRangeEnd('')
                  }}
                  className="shrink-0 rounded-full border border-primary-light px-3 py-1.5 text-xs font-semibold text-ink/60 transition hover:border-primary hover:text-ink"
                >
                  Clear
                </button>
              )}
            </div>
            <div className="mt-2 grid grid-cols-2 items-center gap-2 sm:flex">
              <input
                type="date"
                value={rangeStart}
                max={rangeEnd || undefined}
                onChange={(e) => setRangeStart(e.target.value)}
                aria-label="Range start date"
                className="min-w-0 rounded-full border border-primary-light bg-white px-3 py-1.5 text-sm text-ink outline-none focus:border-primary sm:flex-1"
              />
              <span className="hidden shrink-0 text-ink/30 sm:inline" aria-hidden="true">
                –
              </span>
              <input
                type="date"
                value={rangeEnd}
                min={rangeStart || undefined}
                onChange={(e) => setRangeEnd(e.target.value)}
                aria-label="Range end date"
                className="min-w-0 rounded-full border border-primary-light bg-white px-3 py-1.5 text-sm text-ink outline-none focus:border-primary sm:flex-1"
              />
            </div>
          </div>
        </div>

        {/* Summary strip */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl border border-primary-light/60 bg-white px-4 py-3 text-sm">
          <ArrowDownUp size={16} className="text-primary" />
          <span className="text-ink/60">
            {filtered.length} transaction{filtered.length === 1 ? '' : 's'}
          </span>
          <span className="ml-auto text-ink/60">
            Out:{' '}
            <span className="font-semibold text-expense">
              {formatCurrency(
                filtered
                  .filter((t) => t.transaction_type === 'expense')
                  .reduce((sum, t) => sum + Number(t.amount), 0)
              )}
            </span>
          </span>
          <span className="text-ink/60">
            In:{' '}
            <span className="font-semibold text-income">
              {formatCurrency(
                filtered
                  .filter((t) => t.transaction_type === 'income')
                  .reduce((sum, t) => sum + Number(t.amount), 0)
              )}
            </span>
          </span>
        </div>

        {loadError && (
          <div
            role="alert"
            className="rounded-2xl border border-expense/30 bg-expense/10 px-4 py-3 text-sm text-expense"
          >
            {loadError}{' '}
            <button onClick={load} className="font-semibold underline">
              Retry
            </button>
          </div>
        )}

        {loading ? (
          <div className="rounded-card border border-primary-light/60 bg-white p-10 text-center text-sm text-ink/50">
            Loading transactions…
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-card border border-primary-light/60 bg-white p-10 text-center">
            <p className="text-sm font-medium text-ink">No transactions found</p>
            <p className="mt-1 text-sm text-ink/50">
              Try another search term, widen the period, or add one with the + button.
            </p>
          </div>
        ) : groups === null ? (
          <section
            aria-label="Transactions"
            className="overflow-hidden rounded-card border border-primary-light/60 bg-white shadow-card"
          >
            <ul aria-label="Transactions" className="divide-y divide-primary-light/40">
              {filtered.map((tx) => (
                <TransactionRow key={tx.id} tx={tx} photoCount={photoCounts.get(tx.id) ?? 0} {...rowProps} />
              ))}
            </ul>
          </section>
        ) : (
          groups.map(([label, dayTransactions]) => (
            <section
              key={label}
              aria-label={label}
              className="overflow-hidden rounded-card border border-primary-light/60 bg-white shadow-card"
            >
              <h2 className="border-b border-primary-light/50 bg-primary-light/20 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-ink/60">
                {label}
              </h2>
              <ul className="divide-y divide-primary-light/40">
                {dayTransactions.map((tx) => (
                  <TransactionRow key={tx.id} tx={tx} photoCount={photoCounts.get(tx.id) ?? 0} {...rowProps} />
                ))}
              </ul>
            </section>
          ))
        )}

        <AddTransactionModal
          open={modalOpen || !!editingTx}
          onClose={closeModal}
          initial={prefill}
          transaction={editingTx}
          onSaved={load}
        />

        <ConfirmDialog
          open={!!deletingTx}
          title="Delete transaction?"
          message={`"${deletingTx?.title ?? ''}" will be removed from your history. This cannot be undone.`}
          confirmLabel="Delete"
          onClose={() => setDeletingTx(null)}
          onConfirm={confirmDelete}
        />
      </div>
    </MainLayout>
  )
}
