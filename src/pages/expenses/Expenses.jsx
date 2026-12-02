import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Plus, ScanLine, Search, ArrowDownUp } from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import AddTransactionModal from '../../components/common/AddTransactionModal'
import Button from '../../components/common/Button'
import { useFab } from '../../components/common/FabContext'
import Dropdown from '../../components/common/Dropdown'
import accounts from '../../data/mock/accounts.json'
import categories from '../../data/mock/categories.json'
import { mockTransactions as transactions } from '../../data/mock'
import { formatCurrency } from '../../utils/formatCurrency'

const PERIODS = [
  { value: 'this-month', label: 'This Month' },
  { value: 'last-month', label: 'Last Month' },
  { value: 'all', label: 'All Time' },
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

function TransactionRow({ tx }) {
  const category = categories.find((c) => c.id === tx.category_id)
  const isIncome = tx.transaction_type === 'income'
  const isTransfer = tx.transaction_type === 'transfer'
  const time = new Date(tx.transaction_date).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  })

  const subline = isTransfer
    ? `Transfer · ${accounts.find((a) => a.id === tx.from_account_id)?.name} → ${
        accounts.find((a) => a.id === tx.to_account_id)?.name
      }`
    : `${category?.name ?? 'Uncategorised'} · ${
        accounts.find((a) => a.id === tx.account_id)?.name ?? '—'
      }${tx.location ? ` · ${tx.location}` : ''}`

  return (
    <li className="flex items-center gap-3 px-4 py-3 transition hover:bg-primary-light/15">
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
          isIncome ? 'bg-teal text-income' : isTransfer ? 'bg-periwinkle text-primary' : 'bg-primary-light text-ink'
        }`}
      >
        {(category?.name ?? 'Transfer').slice(0, 2).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink">{tx.description}</p>
        <p className="truncate text-xs text-ink/50">{subline}</p>
      </div>
      <div className="text-right">
        <p className={`text-sm font-semibold ${isIncome ? 'text-income' : isTransfer ? 'text-primary' : 'text-expense'}`}>
          {isIncome ? '+' : isTransfer ? '' : '−'}
          {formatCurrency(Number(tx.amount))}
        </p>
        <p className="text-xs text-ink/40">{time}</p>
      </div>
    </li>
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
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [modalOpenState, setModalOpen] = useState(false)
  const [sort, setSort] = useState('newest')
  // Period filter: this month (default) / last month / all time / custom
  // date range. A complete custom range wins over the chips.
  const [period, setPeriod] = useState('this-month')
  const [rangeStart, setRangeStart] = useState('')
  const [rangeEnd, setRangeEnd] = useState('')
  const rangeActive = rangeStart !== '' && rangeEnd !== ''
  const fab = useFab()
  const location = useLocation()
  const navigate = useNavigate()

  // The receipt scan flow navigates here with { state: { prefill } } so the
  // Add Transaction modal opens pre-filled with the extracted receipt
  // details. Closing it clears the router state so the next manual
  // "Add Transaction" starts fresh.
  const prefill = location.state?.prefill
  const modalOpen = modalOpenState || !!prefill
  function closeModal() {
    setModalOpen(false)
    if (prefill) navigate('.', { replace: true, state: null })
  }

  // Register the real Add Transaction modal as this page's mobile FAB
  // action; clear it when leaving the page so other pages fall back to
  // their placeholder.
  useEffect(() => {
    fab?.setAction({
      label: 'Add Transaction',
      content: (
        <AddTransactionModal
          onClose={closeModal}
          initial={prefill}
        />
      ),
    })
    return () => fab?.setAction(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill])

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
  }, [period, rangeStart, rangeEnd, rangeActive])

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    const result = periodFiltered
      .filter((t) => filter === 'all' || t.transaction_type === filter)
      .filter(
        (t) =>
          !query ||
          t.description.toLowerCase().includes(query) ||
          (t.location ?? '').toLowerCase().includes(query)
      )
    // Amount sorts produce a flat ordered list; date sorts keep
    // newest-first for the day-grouped rendering below.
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
  }, [periodFiltered, filter, search, sort])

  // Group into day buckets for date headers — only for date sorts;
  // amount sorts render a flat ordered list.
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
              placeholder="Search description or location"
              aria-label="Search transactions"
              className="w-full rounded-full border border-primary-light/80 bg-white py-2 pl-9 pr-4 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary"
            />
          </div>
          <div
            role="tablist"
            aria-label="Filter by transaction type"
            className="flex gap-1 rounded-full bg-white p-1 shadow-[0_4px_12px_rgba(17,17,17,0.06)]"
          >
            {FILTERS.map((f) => (
              <button
                key={f.value}
                role="tab"
                aria-selected={filter === f.value}
                onClick={() => setFilter(f.value)}
                className={`rounded-full px-3 py-1.5 text-sm font-medium transition ${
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

        {/* Period chips + custom range + sort */}
        <div className="flex flex-col gap-3 rounded-2xl border border-primary-light/60 bg-white px-4 py-3 shadow-[0_4px_12px_rgba(17,17,17,0.06)] lg:flex-row lg:items-center">
          <div
            role="tablist"
            aria-label="Filter by period"
            className="flex gap-1 rounded-full bg-primary-light/25 p-1"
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
                className={`rounded-full px-3 py-1 text-sm font-medium transition ${
                  !rangeActive && period === p.value
                    ? 'bg-primary text-white'
                    : 'text-ink/60 hover:text-ink'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Custom date range — wins over the chips when complete.
              Mobile: "Custom range" label, then From row, then To row.
              Desktop: inline. */}
          <div className="flex flex-col gap-2 text-sm lg:flex-row lg:items-center lg:gap-2">
            <span className="text-xs font-medium text-ink/50 lg:hidden">
              Custom range
            </span>
            <div className="flex items-center gap-2">
              <span className="hidden text-xs font-medium text-ink/50 lg:inline">
                Custom range:
              </span>
              <span className="w-9 text-xs font-medium text-ink/60 lg:hidden">
                From
              </span>
              <input
                type="date"
                value={rangeStart}
                max={rangeEnd || undefined}
                onChange={(e) => setRangeStart(e.target.value)}
                aria-label="Range start date"
                className="min-w-0 flex-1 rounded-lg border border-primary-light bg-white px-2 py-1.5 text-sm text-ink outline-none focus:border-primary lg:flex-none"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="w-9 text-xs font-medium text-ink/60 lg:hidden">
                To
              </span>
              <input
                type="date"
                value={rangeEnd}
                min={rangeStart || undefined}
                onChange={(e) => setRangeEnd(e.target.value)}
                aria-label="Range end date"
                className="min-w-0 flex-1 rounded-lg border border-primary-light bg-white px-2 py-1.5 text-sm text-ink outline-none focus:border-primary lg:flex-none"
              />
            </div>
          </div>

          <div className="lg:ml-auto">
            <Dropdown
              label="Sort transactions"
              options={SORTS}
              value={sort}
              onChange={setSort}
              minWidth="10rem"
              align="right"
            />
          </div>
        </div>

        {/* Summary strip */}
        <div className="flex items-center gap-2 rounded-2xl border border-primary-light/60 bg-white px-4 py-3 text-sm">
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

        {/* Transaction list: day-grouped (date sorts) or flat (amount sorts) */}
        {filtered.length === 0 ? (
          <div className="rounded-card border border-primary-light/60 bg-white p-10 text-center">
            <p className="text-sm font-medium text-ink">No transactions found</p>
            <p className="mt-1 text-sm text-ink/50">
              Try another search term, widen the period, or add one with the + button.
            </p>
          </div>
        ) : groups === null ? (
          <section
            aria-label="Transactions"
            className="overflow-hidden rounded-card border border-primary-light/60 bg-white shadow-[0_8px_24px_rgba(17,17,17,0.08)]"
          >
            <ul aria-label="Transactions" className="divide-y divide-primary-light/40">
              {filtered.map((tx) => (
                <TransactionRow key={tx.id} tx={tx} />
              ))}
            </ul>
          </section>
        ) : (
          groups.map(([label, dayTransactions]) => (
            <section
              key={label}
              aria-label={label}
              className="overflow-hidden rounded-card border border-primary-light/60 bg-white shadow-[0_8px_24px_rgba(17,17,17,0.08)]"
            >
              <h2 className="border-b border-primary-light/50 bg-primary-light/20 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-ink/60">
                {label}
              </h2>
              <ul className="divide-y divide-primary-light/40">
                {dayTransactions.map((tx) => (
                  <TransactionRow key={tx.id} tx={tx} />
                ))}
              </ul>
            </section>
          ))
        )}

        <AddTransactionModal
          open={modalOpen}
          onClose={closeModal}
          initial={prefill}
        />
      </div>
    </MainLayout>
  )
}
