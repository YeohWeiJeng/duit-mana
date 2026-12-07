/**
 * Analytics page — charts over the user's personal transactions in the
 * mockup theme.
 *
 * Period model: pick a YEAR first, then optionally a MONTH. With only a
 * year selected the summary covers the whole year; picking a month narrows
 * it to that month. "All Time" shows every transaction. The monthly trend
 * has its own start-month pickers (fixed 6-month window).
 * Demo data comes from the mock transactions (normalised to "now").
 */
import { useEffect, useMemo, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { AlertTriangle, Eye, EyeOff } from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import Dropdown from '../../components/common/Dropdown'
import Button from '../../components/common/Button'
import AddTransactionModal from '../../components/common/AddTransactionModal'
import { useFab } from '../../components/common/FabContext'
import { useAuth } from '../../hooks/useAuth'
import { getPreferences } from '../../services/profileService'
import {
  getTransactions,
} from '../../services/analyticsService'
import { formatCurrency } from '../../utils/formatCurrency'

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

// Theme palette for the category donut.
const DONUT_COLORS = [
  '#3E36B0', '#F62088', '#A6DEF7', '#B9DDDF', '#D9D9FF',
  '#111111', '#E5484D', '#30A46C',
]

/** Every year that actually has transaction records (newest first).
 *  Falls back to the current year so the picker never renders empty. */
function availableYears(transactions) {
  if (transactions.length === 0) return [new Date().getFullYear()]
  const years = new Set(
    transactions.map((t) => new Date(t.transaction_date).getFullYear())
  )
  return [...years].sort((a, b) => b - a)
}

function monthKey(year, month) {
  return `${year}-${String(month + 1).padStart(2, '0')}`
}

function monthLabel(key) {
  const [y, m] = key.split('-').map(Number)
  return `${MONTHS[m - 1]} ${y}`
}

function shortMonthLabel(key) {
  const [, m] = key.split('-').map(Number)
  return MONTHS[m - 1].slice(0, 3)
}

function monthStart(key) {
  const [y, m] = key.split('-').map(Number)
  return new Date(y, m - 1, 1)
}

function monthEnd(key) {
  const [y, m] = key.split('-').map(Number)
  return new Date(y, m, 1)
}

function sixMonthWindow(endKey) {
  // The picked month is the LAST of the six; walk backwards from it
  const [y, m] = endKey.split('-').map(Number)
  const keys = []
  for (let i = 5; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1)
    keys.push(monthKey(d.getFullYear(), d.getMonth()))
  }
  return keys
}

/** Compact Y-axis ticks: RM 500, RM 1.2k, RM 12k. */
function compactCurrency(value) {
  const v = Number(value)
  if (Math.abs(v) >= 1000) {
    const k = v / 1000
    return `RM ${k >= 10 ? Math.round(k) : Math.round(k * 10) / 10}k`
  }
  return `RM ${Math.round(v)}`
}

function ChartCard({ title, children }) {
  return (
    <section
      aria-label={typeof title === "string" ? title : "Chart"}
      className="rounded-card border border-primary-light/60 bg-white p-5 shadow-card"
    >
      {typeof title === 'string' ? (
        <h2 className="text-base font-semibold text-ink">{title}</h2>
      ) : (
        title
      )}
      {children}
    </section>
  )
}

const tooltipStyle = {
  borderRadius: '0.75rem',
  border: '1px solid #A6DEF7',
  fontFamily: "'Poppins', sans-serif",
  fontSize: '0.8rem',
}

/** Combined Year→Month pickers. Year selects first; month narrows it.
 *  month = null means "whole year" — offered as an explicit option so
 *  the user can always go back to the yearly view. The trend picker
 *  (startLabel set) always targets a specific month, so it has no
 *  whole-year option. */
function YearMonthPicker({ years, year, month, onYear, onMonth, startLabel }) {
  const yearOptions = years.map((y) => ({ value: String(y), label: String(y) }))
  const monthOptions = startLabel
    ? MONTHS.map((name, index) => ({ value: String(index), label: name }))
    : [
        { value: 'all', label: 'Whole year' },
        ...MONTHS.map((name, index) => ({ value: String(index), label: name })),
      ]

  return (
    <div className="flex flex-wrap items-center gap-2">
      {startLabel && (
        <span className="text-xs font-medium text-ink/50">{startLabel}</span>
      )}
      <Dropdown
        label={startLabel ? 'Trend end year' : 'Select year'}
        options={yearOptions}
        value={year === null ? String(years[0] ?? new Date().getFullYear()) : String(year)}
        onChange={(v) => onYear(Number(v))}
        minWidth="6rem"
      />
      <Dropdown
        label={startLabel ? 'Trend end month' : 'Select month'}
        options={monthOptions}
        value={month === null ? 'all' : String(month)}
        onChange={(v) => onMonth(v === 'all' ? null : Number(v))}
        minWidth="8.5rem"
        align="right"
      />
    </div>
  )
}

export default function Analytics() {
  const { profile } = useAuth()
  const [transactions, setTransactions] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  // Mobile FAB: same Add Transaction modal the Expenses page uses.
  const fab = useFab()
  const [fabOpen, setFabOpen] = useState(false)

  // Preferences: Discreet Mode masks RM totals (reveal toggle like the
  // Dashboard); a positive monthly_budget adds a budget tile + trend line.
  const prefs = getPreferences(profile)
  const discreet = !!prefs.discreet_mode
  const [revealed, setRevealed] = useState(false)
  const [prevDiscreet, setPrevDiscreet] = useState(discreet)
  if (discreet !== prevDiscreet) {
    setPrevDiscreet(discreet)
    if (!discreet) setRevealed(false)
  }
  const money = (v) => (discreet && !revealed ? 'RM ••••' : formatCurrency(v))
  const monthlyBudget =
    Number(prefs.monthly_budget) > 0 ? Number(prefs.monthly_budget) : null

  useEffect(() => {
    fab?.setAction({
      label: 'Add Transaction',
      content: (
        <AddTransactionModal
          onClose={() => setFabOpen(false)}
          onSaved={fetchAll}
        />
      ),
    })
    return () => fab?.setAction(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- register once
  }, [])

  const years = useMemo(() => availableYears(transactions), [transactions])
  const [year, setYear] = useState(null)
  // null = whole year summary; a number = that month only
  const [month, setMonth] = useState(null)
  const [allTime, setAllTime] = useState(false)
  const [trend, setTrend] = useState({ year: null, month: new Date().getMonth() })

  // Picking a concrete year/month narrows the period, so All Time must
  // switch off immediately or the charts would stay stuck on everything.
  function pickYear(y) {
    setAllTime(false)
    setYear(y)
  }
  function pickMonth(m) {
    setAllTime(false)
    setMonth(m)
  }

  // Initial + retry fetch. All setState calls happen inside promise
  // callbacks (asynchronous), never synchronously in the effect body.
  function fetchAll() {
    getTransactions()
      .then((txRows) => {
        setTransactions(txRows)
        // Seed the pickers with the newest year that has records; with
        // no records at all, fall back to the current year so the
        // period strip and charts render a coherent (zero) view
        const newest = txRows.length > 0
          ? availableYears(txRows)[0]
          : new Date().getFullYear()
        setYear((current) => current ?? newest)
        setTrend((t) => (t.year === null ? { ...t, year: newest } : t))
        setLoadError('')
        setLoading(false)
      })
      .catch((err) => {
        setLoadError(err.message ?? 'Could not load analytics data.')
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

  const inMonth = (t, key) => {
    const d = new Date(t.transaction_date)
    return d >= monthStart(key) && d < monthEnd(key)
  }

  // Period transactions: all time / whole year / single month
  const periodTx = useMemo(() => {
    if (year === null) return []
    if (allTime) return transactions
    if (month === null) {
      return transactions.filter(
        (t) => new Date(t.transaction_date).getFullYear() === year
      )
    }
    return transactions.filter((t) => inMonth(t, monthKey(year, month)))
  }, [transactions, year, month, allTime])

  const periodLabel = year === null
    ? ''
    : allTime
      ? 'All time'
      : month === null
        ? `the whole of ${year}`
        : monthLabel(monthKey(year, month))

  const expenses = useMemo(
    () => periodTx.filter((t) => t.transaction_type === 'expense'),
    [periodTx]
  )
  const income = periodTx.filter((t) => t.transaction_type === 'income')
  const totalExpense = expenses.reduce((s, t) => s + Number(t.amount), 0)
  const totalIncome = income.reduce((s, t) => s + Number(t.amount), 0)
  const netSaved = totalIncome - totalExpense
  const savingsRate =
    totalIncome > 0 ? `${((netSaved / totalIncome) * 100).toFixed(1)}%` : '—'

  const summaryData = [
    { name: 'Income', amount: totalIncome },
    { name: 'Expense', amount: totalExpense },
  ]

  // Category donut (expenses only) — names come flattened from the service
  const categoryData = useMemo(() => {
    const totals = new Map()
    for (const tx of expenses) {
      const name = tx.category_name ?? 'Other'
      totals.set(name, (totals.get(name) ?? 0) + Number(tx.amount))
    }
    return [...totals.entries()]
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
  }, [expenses])

  // Account breakdown (expenses per account), highest spend first
  const accountData = useMemo(() => {
    const totals = new Map()
    for (const tx of expenses) {
      const name = tx.account_name ?? 'Other'
      totals.set(name, (totals.get(name) ?? 0) + Number(tx.amount))
    }
    return [...totals.entries()]
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
  }, [expenses])

  // Top merchants: group expenses by merchant, falling back to title or
  // description when the receipt had no merchant field. Top 5 by spend.
  const merchantData = useMemo(() => {
    const totals = new Map()
    for (const tx of expenses) {
      const name = tx.merchant ?? tx.title ?? tx.description ?? 'Other'
      const entry = totals.get(name) ?? { total: 0, visits: 0 }
      entry.total += Number(tx.amount)
      entry.visits += 1
      totals.set(name, entry)
    }
    return [...totals.entries()]
      .map(([name, { total, visits }]) => ({ name, total, visits }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 5)
  }, [expenses])

  // Monthly trend: fixed 6-month window ENDING at the picked month
  const trendData = useMemo(() => {
    if (trend.year === null) return []
    const endKey = monthKey(trend.year, trend.month)
    return sixMonthWindow(endKey).map((key) => ({
      name: shortMonthLabel(key),
      fullLabel: monthLabel(key),
      Income: transactions
        .filter((t) => t.transaction_type === 'income' && inMonth(t, key))
        .reduce((s, t) => s + Number(t.amount), 0),
      Expense: transactions
        .filter((t) => t.transaction_type === 'expense' && inMonth(t, key))
        .reduce((s, t) => s + Number(t.amount), 0),
    }))
  }, [transactions, trend])

  const trendWindow = trend.year === null
    ? sixMonthWindow(monthKey(new Date().getFullYear(), new Date().getMonth()))
    : sixMonthWindow(monthKey(trend.year, trend.month))

  // Budget tile only makes sense against a single month's spending
  const showBudgetTile =
    monthlyBudget != null && !allTime && month !== null
  const budgetRemaining = monthlyBudget != null ? monthlyBudget - totalExpense : 0

  return (
    <MainLayout title="Analytics">
      <div className="mx-auto max-w-5xl space-y-4">
        {/* Load error: banner with retry */}
        {loadError && (
          <div
            role="alert"
            className="flex items-center gap-3 rounded-2xl border border-expense/30 bg-expense/10 px-4 py-3 text-sm text-expense"
          >
            <AlertTriangle size={18} className="shrink-0" />
            <span className="min-w-0 flex-1">{loadError}</span>
            <Button variant="secondary" onClick={retry} className="shrink-0">
              Retry
            </Button>
          </div>
        )}

        {/* First load: skeleton pulse blocks in theme colors */}
        {loading && transactions.length === 0 ? (
          <div className="space-y-4" aria-label="Loading analytics" role="status">
            <div className="h-20 animate-pulse rounded-card bg-primary-light/40" />
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="h-72 animate-pulse rounded-card bg-primary-light/40" />
              <div className="h-72 animate-pulse rounded-card bg-primary-light/40" />
            </div>
            <div className="h-72 animate-pulse rounded-card bg-primary-light/40" />
          </div>
        ) : (
          <>
        {/* Summary strip: Year→Month pickers, All Time, then Showing */}
        <div className="rounded-card border border-primary-light/60 bg-white p-4 shadow-card">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <YearMonthPicker
              years={years}
              year={year}
              month={month}
              onYear={pickYear}
              onMonth={pickMonth}
            />
            <div className="flex items-center gap-2 sm:ml-auto">
              {discreet && (
                <button
                  type="button"
                  onClick={() => setRevealed((v) => !v)}
                  aria-pressed={revealed}
                  aria-label={revealed ? 'Hide amounts' : 'Reveal amounts'}
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-primary-light text-ink/60 transition hover:text-ink"
                >
                  {revealed ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              )}
              <button
                type="button"
                aria-pressed={allTime}
                onClick={() => setAllTime((v) => !v)}
                className={`rounded-full px-3 py-1.5 text-sm font-medium transition ${
                  allTime
                    ? 'bg-primary text-white'
                    : 'border border-primary-light text-ink/60 hover:text-ink'
                }`}
              >
                All Time
              </button>
            </div>
          </div>

          {/* Desktop: Showing + in/out inline */}
          <div className="mt-3 hidden items-center gap-2 text-sm sm:flex">
            <p className="text-ink/60">
              Showing:{' '}
              <span className="font-semibold text-ink">{periodLabel}</span>
            </p>
            <span className="font-semibold text-income">
              +{formatCurrency(totalIncome)} in
            </span>
            <span className="text-ink/40">/</span>
            <span className="font-semibold text-expense">
              −{formatCurrency(totalExpense)} out
            </span>
          </div>

          {/* Mobile: centered Showing row, then in | out with separator.
              All Time already sits in the first row, so no duplicate. */}
          <div className="mt-3 border-t border-primary-light/40 pt-3 sm:hidden">
            <p className="text-center text-sm text-ink/60">
              Showing:{' '}
              <span className="font-semibold text-ink">{periodLabel}</span>
            </p>
            <div className="mt-2 flex items-center justify-center gap-3 text-sm">
              <span className="font-semibold text-income">
                +{formatCurrency(totalIncome)} in
              </span>
              <span className="h-4 w-px bg-primary-light" aria-hidden="true" />
              <span className="font-semibold text-expense">
                −{formatCurrency(totalExpense)} out
              </span>
            </div>
          </div>
        </div>

        {/* KPI strip: Income / Expenses / Net Saved / Savings Rate
            (+ Monthly Budget status for a single month with a budget) */}
        <div
          className={
            showBudgetTile
              ? 'grid grid-cols-2 gap-4 lg:grid-cols-5'
              : 'grid grid-cols-2 gap-4 lg:grid-cols-4'
          }
        >
          <div className="rounded-card border border-primary-light/60 bg-white p-4 shadow-card">
            <p className="text-xs font-medium uppercase tracking-wide text-ink/50">
              Income
            </p>
            <p className="mt-1 text-lg font-bold text-income sm:text-xl">
              {money(totalIncome)}
            </p>
          </div>
          <div className="rounded-card border border-primary-light/60 bg-white p-4 shadow-card">
            <p className="text-xs font-medium uppercase tracking-wide text-ink/50">
              Expenses
            </p>
            <p className="mt-1 text-lg font-bold text-expense sm:text-xl">
              {money(totalExpense)}
            </p>
          </div>
          <div className="rounded-card border border-primary-light/60 bg-white p-4 shadow-card">
            <p className="text-xs font-medium uppercase tracking-wide text-ink/50">
              Net Saved
            </p>
            <p
              className={`mt-1 text-lg font-bold sm:text-xl ${
                netSaved >= 0 ? 'text-income' : 'text-expense'
              }`}
            >
              {money(netSaved)}
            </p>
          </div>
          <div className="rounded-card border border-primary-light/60 bg-white p-4 shadow-card">
            <p className="text-xs font-medium uppercase tracking-wide text-ink/50">
              Savings Rate
            </p>
            <p className="mt-1 text-lg font-bold text-ink sm:text-xl">
              {savingsRate}
            </p>
          </div>
          {showBudgetTile && (
            <div className="col-span-2 rounded-card border border-primary-light/60 bg-white p-4 shadow-card lg:col-span-1">
              <p className="text-xs font-medium uppercase tracking-wide text-ink/50">
                Monthly Budget
              </p>
              <p
                className={`mt-1 text-lg font-bold sm:text-xl ${
                  budgetRemaining >= 0 ? 'text-income' : 'text-expense'
                }`}
              >
                {budgetRemaining >= 0
                  ? `${money(budgetRemaining)} left`
                  : `${money(-budgetRemaining)} over`}
              </p>
              <p className="mt-1 text-xs text-ink/50">
                of {money(monthlyBudget)}
              </p>
            </div>
          )}
        </div>

        {/* Income vs expense + category donut */}
        <div className="grid gap-4 lg:grid-cols-2">
          <ChartCard title="Income vs Expense">
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={summaryData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#A6DEF766" />
                  <XAxis dataKey="name" tick={{ fontFamily: 'Poppins', fontSize: 12 }} />
                  <YAxis
                    tick={{ fontFamily: 'Poppins', fontSize: 11 }}
                    tickFormatter={compactCurrency}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(value) => money(Number(value))}
                  />
                  <Bar dataKey="amount" radius={[8, 8, 0, 0]}>
                    <Cell fill="#30A46C" />
                    <Cell fill="#E5484D" />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>

          <ChartCard title="Spending by Category">
            {categoryData.length === 0 ? (
              <p className="py-16 text-center text-sm text-ink/50">
                No expenses in this period.
              </p>
            ) : (
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="h-48 shrink-0 sm:h-56 sm:flex-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={categoryData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius="50%"
                        outerRadius="80%"
                        paddingAngle={3}
                      >
                        {categoryData.map((entry, index) => (
                          <Cell key={entry.name} fill={DONUT_COLORS[index % DONUT_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={tooltipStyle}
                        formatter={(value) => money(Number(value))}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                {/* Ranked list instead of a squashed Legend */}
                <ul className="min-w-0 flex-1 space-y-2">
                  {categoryData.map((entry, index) => (
                    <li
                      key={entry.name}
                      className="flex items-center gap-2 text-sm"
                    >
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor:
                            DONUT_COLORS[index % DONUT_COLORS.length],
                        }}
                      />
                      <span className="min-w-0 flex-1 truncate text-ink">
                        {entry.name}
                      </span>
                      <span className="shrink-0 text-xs text-ink/50">
                        {totalExpense > 0
                          ? `${Math.round((entry.value / totalExpense) * 100)}%`
                          : '0%'}
                      </span>
                      <span className="shrink-0 font-semibold text-ink">
                        {money(entry.value)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </ChartCard>
        </div>

        {/* Monthly trend with its own start-month pickers */}
        <ChartCard
          title={
            <span className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-base font-semibold text-ink">
                Monthly Trend (6 months)
              </span>
              <YearMonthPicker
                years={years}
                year={trend.year}
                month={trend.month}
                onYear={(y) => setTrend((t) => ({ ...t, year: y }))}
                onMonth={(m) => setTrend((t) => ({ ...t, month: m }))}
                startLabel="Ending month:"
              />
            </span>
          }
        >
          <p className="mb-2 text-xs text-ink/50">
            {monthLabel(trendWindow[0])} – {monthLabel(trendWindow[5])}
          </p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trendData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#A6DEF766" />
                <XAxis dataKey="name" tick={{ fontFamily: 'Poppins', fontSize: 12 }} />
                <YAxis
                  tick={{ fontFamily: 'Poppins', fontSize: 11 }}
                  tickFormatter={compactCurrency}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(value) => money(Number(value))}
                  labelFormatter={(label, payload) =>
                    payload?.[0]?.payload?.fullLabel ?? label
                  }
                />
                <Legend wrapperStyle={{ fontFamily: 'Poppins', fontSize: 12 }} />
                {monthlyBudget != null && (
                  <ReferenceLine
                    y={monthlyBudget}
                    stroke="#F62088"
                    strokeDasharray="6 4"
                    label={{
                      value: 'Budget',
                      position: 'insideTopRight',
                      fontFamily: 'Poppins',
                      fontSize: 11,
                      fill: '#F62088',
                    }}
                  />
                )}
                <Bar dataKey="Income" fill="#30A46C" radius={[6, 6, 0, 0]} />
                <Bar dataKey="Expense" fill="#E5484D" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        {/* Account breakdown + top merchants */}
        <div className="grid gap-4 lg:grid-cols-2">
          <ChartCard title="Spending by Account">
            {accountData.length === 0 ? (
              <p className="py-16 text-center text-sm text-ink/50">
                No expenses in this period.
              </p>
            ) : (
              <ul className="divide-y divide-primary-light/40">
                {accountData.map((entry) => (
                  <li key={entry.name} className="px-1 py-3">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-ink">{entry.name}</span>
                      <span className="font-semibold text-expense">
                        {money(entry.value)}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-primary-light/40">
                        <div
                          className="h-full rounded-full bg-expense"
                          style={{
                            width: `${
                              totalExpense > 0
                                ? Math.round((entry.value / totalExpense) * 100)
                                : 0
                            }%`,
                          }}
                        />
                      </div>
                      <span className="w-9 shrink-0 text-right text-xs text-ink/50">
                        {totalExpense > 0
                          ? `${Math.round((entry.value / totalExpense) * 100)}%`
                          : '0%'}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </ChartCard>

          <ChartCard title="Top Merchants">
            {merchantData.length === 0 ? (
              <p className="py-16 text-center text-sm text-ink/50">
                No expenses in this period.
              </p>
            ) : (
              <ul className="divide-y divide-primary-light/40">
                {merchantData.map((entry, index) => (
                  <li
                    key={entry.name}
                    className="flex items-center gap-3 px-1 py-3 text-sm"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-light/40 text-xs font-bold text-primary">
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-ink">
                      {entry.name}
                      <span className="ml-2 text-xs text-ink/50">
                        {entry.visits} {entry.visits === 1 ? 'visit' : 'visits'}
                      </span>
                    </span>
                    <span className="shrink-0 font-semibold text-expense">
                      {money(entry.total)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </ChartCard>
        </div>
          </>
        )}
      </div>

      {/* Mobile FAB target modal (Sidebar clones it with open/onClose) */}
      <AddTransactionModal
        open={fabOpen}
        onClose={() => setFabOpen(false)}
        onSaved={fetchAll}
      />
    </MainLayout>
  )
}
