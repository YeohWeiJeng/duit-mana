import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ArrowRight, BellRing, Eye, EyeOff, Plus, ScanLine, Target, TrendingDown, TrendingUp, Wallet, X } from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import AddTransactionModal from '../../components/common/AddTransactionModal'
import Button from '../../components/common/Button'
import { useFab } from '../../components/common/FabContext'
import { Avatar } from '../../components/common/Navbar'
import { useAuth } from '../../hooks/useAuth'
import { getPreferences } from '../../services/profileService'
import { getPendingCaptureCount } from '../../services/captureService'
import {
  getTransactions,
  getAccountsWithBalances,
} from '../../services/analyticsService'
import { computeBalances } from '../../services/dashboardService'
import { formatCurrency } from '../../utils/formatCurrency'

const ACCOUNT_ICONS = { cash: Wallet, ewallet: Wallet, bank: Wallet }

function startOfToday() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}

/** Calendar-based "this week" (Monday start) and "this month" boundaries.
 *  Optionally based on another date, for previous-period comparisons. */
function startOfWeek(base = new Date()) {
  const d = startOfDay(base)
  const day = (d.getDay() + 6) % 7 // Monday = 0
  d.setDate(d.getDate() - day)
  return d
}

function startOfMonth(base = new Date()) {
  const d = startOfDay(base)
  d.setDate(1)
  return d
}

function startOfDay(d) {
  const copy = new Date(d)
  copy.setHours(0, 0, 0, 0)
  return copy
}

function spentSince(transactions, since) {
  return transactions
    .filter((t) => t.transaction_type === 'expense')
    .filter((t) => new Date(t.transaction_date) >= since)
    .reduce((total, t) => total + Number(t.amount), 0)
}

/** Percentage change vs the same-length previous period, or null when
 *  the previous period has no spend to compare against. */
function trendPercent(transactions, since, previousSince) {
  const current = spentSince(transactions, since)
  const previous = spentSince(
    transactions,
    previousSince
  ) - spentSince(transactions, since)
  if (previous <= 0) return null
  return Math.round(((current - previous) / previous) * 100)
}

function greeting() {
  const hour = new Date().getHours()
  if (hour < 5) return 'Good Night' // past midnight small hours
  if (hour < 12) return 'Good Morning'
  if (hour < 18) return 'Good Afternoon'
  return 'Good Evening'
}

function RecentTransaction({ tx }) {
  // Names come flattened from analyticsService
  const isIncome = tx.transaction_type === 'income'
  const isTransfer = tx.transaction_type === 'transfer'
  const time = new Date(tx.transaction_date).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  })
  const initials = (isTransfer ? 'Transfer' : tx.category_name ?? '??')
    .slice(0, 2)
    .toUpperCase()

  return (
    <li className="flex items-center gap-3 px-4 py-3 transition hover:bg-primary-light/15">
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
          isIncome ? 'bg-teal text-income' : 'bg-primary-light text-ink'
        }`}
      >
        {initials}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink">
          {tx.title ?? tx.description}
        </p>
        <p className="truncate text-xs text-ink/50">
          {isTransfer
            ? `Transfer · ${tx.account_name ?? '—'} → ${tx.to_account_name ?? '—'}`
            : `${tx.category_name ?? 'Uncategorised'} · ${tx.account_name ?? '—'}`}
        </p>
      </div>
      <div className="text-right">
        <p className={`text-sm font-semibold ${isIncome ? 'text-income' : 'text-expense'}`}>
          {isIncome ? '+' : isTransfer ? '' : '−'}
          {formatCurrency(Number(tx.amount))}
        </p>
        <p className="text-xs text-ink/40">{time}</p>
      </div>
    </li>
  )
}

export default function Dashboard() {
  const { profile } = useAuth()
  const [transactions, setTransactions] = useState([])
  const [accounts, setAccounts] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [pendingCaptures, setPendingCaptures] = useState(0)
  const [balanceNudgeDismissed, setBalanceNudgeDismissed] = useState(false)
  // First-run nudge: shown while every account still has a zero opening
  // balance, unless dismissed.
  const showBalanceNudge =
    !balanceNudgeDismissed &&
    accounts.length > 0 &&
    accounts.every((a) => Number(a.opening_balance) === 0)

  const [modalOpen, setModalOpen] = useState(false)
  const fab = useFab()

  // Initial + retry fetch; setState only inside promise callbacks.
  // The pending-capture count is fetched alongside (best-effort: a
  // failure just means no nudge, never a broken dashboard).
  function fetchAll() {
    Promise.all([
      getTransactions(),
      getAccountsWithBalances(),
      getPendingCaptureCount().catch(() => 0),
    ])
      .then(([txRows, accountRows, captureCount]) => {
        setTransactions(txRows)
        setAccounts(accountRows)
        setPendingCaptures(captureCount)
        setLoadError('')
        setLoading(false)
      })
      .catch((err) => {
        setLoadError(err.message ?? 'Could not load dashboard data.')
        setLoading(false)
      })
  }

  function retry() {
    setLoading(true)
    fetchAll()
  }

  useEffect(() => {
    fetchAll()
  }, [])

  // Register the Add Transaction modal as this page's mobile FAB action;
  // a successful save refreshes the numbers on the page.
  useEffect(() => {
    fab?.setAction({
      label: 'Add Transaction',
      content: (
        <AddTransactionModal
          onClose={() => setModalOpen(false)}
          onSaved={fetchAll}
        />
      ),
    })
    return () => fab?.setAction(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- register once
  }, [])

  const spentToday = spentSince(transactions, startOfToday())
  const spentWeek = spentSince(transactions, startOfWeek())
  const spentMonth = spentSince(transactions, startOfMonth())
  // Real week/month trend vs the previous calendar period (null hides
  // the badge — the old UI hardcoded 8% / 12%)
  const weekTrend = trendPercent(
    transactions,
    startOfWeek(),
    startOfWeek(new Date(startOfWeek().getTime() - 7 * 86400000))
  )
  const monthTrend = trendPercent(
    transactions,
    startOfMonth(),
    startOfMonth(new Date(startOfMonth().getFullYear(), startOfMonth().getMonth() - 1, 1))
  )
  const balancesByAccount = useMemo(
    () => computeBalances(accounts, transactions),
    [accounts, transactions]
  )
  const totalBalance = accounts.reduce(
    (total, a) => total + (balancesByAccount[a.id] ?? 0),
    0
  )
  const recent = transactions.slice(0, 5)

  // Preferences: Discreet Mode masks RM balances with a quick reveal
  // toggle; a positive monthly_budget shows a spend progress bar.
  const prefs = getPreferences(profile)
  const discreet = !!prefs.discreet_mode
  // Reset the reveal during render when the preference flips back off
  const [revealed, setRevealed] = useState(false)
  const [prevDiscreet, setPrevDiscreet] = useState(discreet)
  if (discreet !== prevDiscreet) {
    setPrevDiscreet(discreet)
    if (!discreet) setRevealed(false)
  }
  const showMoney = !discreet || revealed
  const money = (v) => (showMoney ? formatCurrency(v) : 'RM ••••')
  const monthlyBudget = Number(prefs.monthly_budget) > 0 ? Number(prefs.monthly_budget) : null
  const budgetPct =
    monthlyBudget != null
      ? Math.min(100, Math.round((spentMonth / monthlyBudget) * 100))
      : null
  // Progress bar color: warn at >= 80%, danger (expense) at >= 100%
  const budgetBarColor =
    budgetPct == null
      ? 'bg-primary'
      : budgetPct >= 100
        ? 'bg-expense'
        : budgetPct >= 80
          ? 'bg-accent'
          : 'bg-primary'

  return (
    <MainLayout title="Dashboard">
      {/* Load error: banner with retry */}
      {loadError && (
        <div
          role="alert"
          className="mx-auto mb-4 flex max-w-6xl items-center gap-3 rounded-2xl border border-expense/30 bg-expense/10 px-4 py-3 text-sm text-expense"
        >
          <AlertTriangle size={18} className="shrink-0" />
          <span className="min-w-0 flex-1">{loadError}</span>
          <Button variant="secondary" onClick={retry} className="shrink-0">
            Retry
          </Button>
        </div>
      )}

      <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-3">
        {/* Left column: hero + accounts + recent transactions */}
        <div className="space-y-6 lg:col-span-2">
          {/* Gradient hero card — "Spent Today" like the mockup's "Visits for Today" */}
          <section className="overflow-hidden rounded-card bg-linear-to-r from-primary to-primary/70 p-6 text-white shadow-[0_12px_32px_rgba(62,54,176,0.35)] sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-sm font-medium text-white/80">{greeting()}, {profile?.full_name ?? "there"}!</h2>
                <p className="mt-3 text-sm font-medium text-white/80">Spent Today</p>
                <p className="text-4xl font-bold sm:text-5xl">{money(spentToday)}</p>
              </div>
              {discreet && (
                <button
                  type="button"
                  onClick={() => setRevealed((v) => !v)}
                  aria-pressed={revealed}
                  aria-label={revealed ? 'Hide balances' : 'Reveal balances'}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
                >
                  {revealed ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              )}
              <div className="hidden h-16 w-16 items-center justify-center rounded-2xl bg-white/15 sm:flex">
                <Wallet className="h-8 w-8 text-white" />
              </div>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-white/12 p-4">
                <p className="text-xs font-medium text-white/75">This Week</p>
                <p className="mt-1 flex items-baseline gap-2 text-xl font-semibold">
                  {money(spentWeek)}
                  {weekTrend !== null && (
                    <span
                      className={`flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold text-white ${
                        weekTrend > 0 ? 'bg-expense/25' : 'bg-income/20'
                      }`}
                    >
                      {weekTrend > 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
                      {Math.abs(weekTrend)}%
                    </span>
                  )}
                </p>
              </div>
              <div className="rounded-2xl bg-white/12 p-4">
                <p className="text-xs font-medium text-white/75">This Month</p>
                <p className="mt-1 flex items-baseline gap-2 text-xl font-semibold">
                  {money(spentMonth)}
                  {monthTrend !== null && (
                    <span
                      className={`flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold text-white ${
                        monthTrend > 0 ? 'bg-expense/25' : 'bg-income/20'
                      }`}
                    >
                      {monthTrend > 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
                      {Math.abs(monthTrend)}%
                    </span>
                  )}
                </p>
              </div>
            </div>

            <p className="mt-4 text-sm font-medium text-white/80">
              Total balance across accounts:{' '}
              <span className="font-bold text-white">{money(totalBalance)}</span>
            </p>

            {/* Monthly budget progress bar (only when a target is set) */}
            {monthlyBudget != null && (
              <div className="mt-4 rounded-2xl bg-white/12 p-4">
                <div className="flex items-center justify-between gap-2 text-xs font-medium text-white/80">
                  <span className="flex items-center gap-1.5">
                    <Target size={14} />
                    Monthly Budget
                  </span>
                  <span>
                    {money(spentMonth)} of {money(monthlyBudget)}
                    {budgetPct != null && ` · ${budgetPct}%`}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={budgetPct ?? 0}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Monthly budget usage"
                  className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/25"
                >
                  <div
                    className={`h-full rounded-full transition-all ${budgetBarColor}`}
                    style={{ width: `${budgetPct ?? 0}%` }}
                  />
                </div>
                {budgetPct != null && budgetPct >= 100 && (
                  <p className="mt-1.5 text-xs font-semibold text-white">
                    Over budget for this month.
                  </p>
                )}
              </div>
            )}
          </section>

          {/* First-run nudge: set opening balances */}
          {showBalanceNudge && (
            <div className="flex items-center gap-3 rounded-2xl border border-accent/30 bg-accent/10 px-4 py-3 text-sm">
              <span className="min-w-0 flex-1 text-ink/80">
                Just started?{' '}
                <span className="font-semibold text-ink">
                  Set your starting balances
                </span>{' '}
                on your Profile so your numbers are accurate.
              </span>
              <Link
                to="/profile"
                className="shrink-0 rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-primary/90"
              >
                Set now
              </Link>
              <button
                type="button"
                aria-label="Dismiss balance nudge"
                onClick={() => setBalanceNudgeDismissed(true)}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink/50 transition hover:bg-white/60 hover:text-ink"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* Auto-capture nudge: pending captures to review */}
          {pendingCaptures > 0 && (
            <Link
              to="/captures"
              className="flex items-center gap-3 rounded-2xl border border-primary-light/70 bg-white px-4 py-3 text-sm shadow-card transition hover:border-primary/40"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
                <BellRing size={16} />
              </span>
              <span className="min-w-0 flex-1 text-ink/80">
                <span className="font-semibold text-ink">
                  {pendingCaptures} auto-captured{' '}
                  {pendingCaptures === 1 ? 'transaction' : 'transactions'}
                </span>{' '}
                waiting for your review.
              </span>
              <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-primary">
                Review now <ArrowRight size={14} />
              </span>
            </Link>
          )}

          {/* Account balance cards */}
          <section aria-labelledby="accounts-heading">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="accounts-heading" className="text-base font-semibold text-ink">
                My Accounts
              </h2>
              <Link
                to="/expenses"
                className="flex items-center gap-1 text-sm font-medium text-primary hover:text-primary/80"
              >
                Manage <ArrowRight size={14} />
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {loading && accounts.length === 0 ? (
                [0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-24 animate-pulse rounded-2xl bg-primary-light/40"
                    role="status"
                    aria-label="Loading accounts"
                  />
                ))
              ) : (
                accounts.map((account) => {
                  const Icon = ACCOUNT_ICONS[account.account_type] ?? Wallet
                  return (
                    <div
                      key={account.id}
                      className="rounded-2xl border border-primary-light/60 bg-primary-light/20 p-4"
                    >
                      <div className="flex items-center gap-2 text-ink/70">
                        <Icon size={16} />
                        <p className="truncate text-xs font-medium">{account.name}</p>
                      </div>
                      <p className="mt-2 text-xl font-bold text-ink">
                        {money(balancesByAccount[account.id] ?? 0)}
                      </p>
                    </div>
                  )
                })
              )}
            </div>
          </section>

          {/* Recent transactions */}
          <section
            aria-labelledby="recent-heading"
            className="overflow-hidden rounded-card border border-primary-light/60 bg-white shadow-card"
          >
            <div className="flex items-center justify-between border-b border-primary-light/50 px-4 py-3">
              <h2 id="recent-heading" className="text-base font-semibold text-ink">
                Recent Transactions
              </h2>
              <Link
                to="/expenses"
                className="text-sm font-medium text-primary hover:text-primary/80"
              >
                View All
              </Link>
            </div>
            <ul className="divide-y divide-primary-light/40">
              {recent.map((tx) => (
                <RecentTransaction key={tx.id} tx={tx} />
              ))}
            </ul>
          </section>
        </div>

        {/* Right column: quick actions */}
        <div className="space-y-6">
          <section
            aria-labelledby="quick-heading"
            className="rounded-card border border-primary-light/60 bg-white p-5 shadow-card"
          >
            <h2 id="quick-heading" className="text-base font-semibold text-ink">
              Quick Actions
            </h2>
            <div className="mt-4 flex flex-col gap-2">
              <Button size="lg" className="w-full" onClick={() => setModalOpen(true)}>
                <Plus size={18} />
                Add Transaction
              </Button>
              <Button variant="secondary" size="lg" className="w-full" to="/expenses/scan">
                <ScanLine size={18} />
                Scan Receipt
              </Button>
            </div>
          </section>

          <div className="hidden justify-center lg:flex">
            <Avatar name={profile?.full_name ?? "?"} size="lg" colorIndex={1} />
          </div>
        </div>
      </div>

      <AddTransactionModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSaved={fetchAll}
      />
    </MainLayout>
  )
}
