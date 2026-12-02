/**
 * Analytics page — charts over the user's personal transactions, all in
 * the mockup theme. The summary charts cover any single month (month
 * picker) or all time; the monthly trend has its own 6-month window
 * (user picks the start month). Group debts expand for details.
 * Demo data comes from the mock transactions (normalised to "now" so
 * recent months always have content). Backend phase swaps the source.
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
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ChevronDown, Users } from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import accounts from '../../data/mock/accounts.json'
import categories from '../../data/mock/categories.json'
import { mockTransactions as transactions } from '../../data/mock'
import { getGroups, subscribe, MY_ID } from '../../data/mock/groupStore'
import { formatCurrency } from '../../utils/formatCurrency'

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

// Theme palette for the category donut (mockup colors first, then fills).
const DONUT_COLORS = [
  '#3E36B0', '#F62088', '#A6DEF7', '#B9DDDF', '#D9D9FF',
  '#111111', '#E5484D', '#30A46C',
]

/** Month key "YYYY-MM" helpers. */
function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function monthLabel(key) {
  const [year, month] = key.split('-').map(Number)
  return `${MONTH_NAMES[month - 1]} ${year}`
}

function shortMonthLabel(key) {
  const [, month] = key.split('-').map(Number)
  return MONTH_NAMES[month - 1].slice(0, 3)
}

function monthStart(key) {
  const [year, month] = key.split('-').map(Number)
  return new Date(year, month - 1, 1)
}

function monthEnd(key) {
  const [year, month] = key.split('-').map(Number)
  return new Date(year, month, 1)
}

/** Available months for pickers: the last 24 months, newest first. */
function availableMonths() {
  const keys = []
  const now = new Date()
  for (let i = 0; i < 24; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    keys.push(monthKey(d))
  }
  return keys
}

/** Six consecutive month keys starting at startKey (chronological). */
function sixMonthWindow(startKey) {
  const [year, month] = startKey.split('-').map(Number)
  const keys = []
  for (let i = 0; i < 6; i++) {
    const d = new Date(year, month - 1 + i, 1)
    keys.push(monthKey(d))
  }
  return keys
}

function ChartCard({ title, children }) {
  return (
    <section
      aria-label={title}
      className="rounded-card border border-primary-light/60 bg-white p-5 shadow-[0_8px_24px_rgba(17,17,17,0.08)]"
    >
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {children}
    </section>
  )
}

const tooltipStyle = {
  borderRadius: '0.75rem',
  border: '1px solid #A6DEF7',
  fontFamily: 'Poppins, sans-serif',
  fontSize: '0.8rem',
}

function MonthSelect({ value, onChange, label, months }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="rounded-full border border-primary-light bg-white px-3 py-1.5 text-sm font-medium text-ink outline-none transition focus:border-primary"
    >
      {months.map((key) => (
        <option key={key} value={key}>
          {monthLabel(key)}
        </option>
      ))}
    </select>
  )
}

export default function Analytics() {
  const months = useMemo(() => availableMonths(), [])
  const [month, setMonth] = useState(months[0]) // current month
  const [trendStart, setTrendStart] = useState(months[0])
  const [showDebtDetails, setShowDebtDetails] = useState(false)
  const [groups, setGroups] = useState(getGroups)
  useEffect(() => subscribe(setGroups), [])

  const inMonth = (t, key) => {
    const d = new Date(t.transaction_date)
    return d >= monthStart(key) && d < monthEnd(key)
  }

  // All-time vs single-month transactions
  const periodTx = useMemo(
    () => (month === 'all' ? transactions : transactions.filter((t) => inMonth(t, month))),
    [month]
  )
  const expenses = useMemo(
    () => periodTx.filter((t) => t.transaction_type === 'expense'),
    [periodTx]
  )
  const income = periodTx.filter((t) => t.transaction_type === 'income')
  const totalExpense = expenses.reduce((s, t) => s + Number(t.amount), 0)
  const totalIncome = income.reduce((s, t) => s + Number(t.amount), 0)

  // Income vs expense comparison bars
  const summaryData = [
    { name: 'Income', amount: totalIncome },
    { name: 'Expense', amount: totalExpense },
  ]

  // Category donut (expenses only)
  const categoryData = useMemo(() => {
    const totals = new Map()
    for (const tx of expenses) {
      const name = categories.find((c) => c.id === tx.category_id)?.name ?? 'Other'
      totals.set(name, (totals.get(name) ?? 0) + Number(tx.amount))
    }
    return [...totals.entries()]
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
  }, [expenses])

  // Account breakdown (expenses per account)
  const accountData = useMemo(() => {
    const totals = new Map()
    for (const tx of expenses) {
      const name = accounts.find((a) => a.id === tx.account_id)?.name ?? 'Other'
      totals.set(name, (totals.get(name) ?? 0) + Number(tx.amount))
    }
    return [...totals.entries()].map(([name, value]) => ({ name, value }))
  }, [expenses])

  // Monthly trend: fixed 6-month window starting at the picked month
  const trendData = useMemo(() => {
    return sixMonthWindow(trendStart).map((key) => ({
      name: shortMonthLabel(key),
      fullLabel: monthLabel(key),
      Income: transactions
        .filter((t) => t.transaction_type === 'income' && inMonth(t, key))
        .reduce((s, t) => s + Number(t.amount), 0),
      Expense: transactions
        .filter((t) => t.transaction_type === 'expense' && inMonth(t, key))
        .reduce((s, t) => s + Number(t.amount), 0),
    }))
  }, [trendStart])

  // Group debts from active groups only (same logic as the dashboard)
  const myDebts = []
  const owedToMe = []
  for (const group of groups) {
    if (group.status === 'closed') continue
    const me = group.members.find((m) => m.user_id === MY_ID && m.status !== 'invited')
    if (!me || Number(me.net_balance) === 0) continue
    const entry = { groupName: group.name, amount: Math.abs(Number(me.net_balance)) }
    if (Number(me.net_balance) < 0) myDebts.push(entry)
    else owedToMe.push(entry)
  }
  const totalOwed = myDebts.reduce((t, d) => t + d.amount, 0)
  const totalOwedToMe = owedToMe.reduce((t, d) => t + d.amount, 0)

  return (
    <MainLayout title="Analytics">
      <div className="mx-auto max-w-5xl space-y-4">
        {/* Summary strip + month picker */}
        <div className="rounded-card border border-primary-light/60 bg-white p-4 shadow-[0_8px_24px_rgba(17,17,17,0.08)]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <p className="text-sm text-ink/60">
              Showing{' '}
              <span className="font-semibold text-ink">
                {month === 'all' ? 'all time' : monthLabel(month)}
              </span>
            </p>
            <div className="flex items-center gap-2 sm:ml-auto">
              <MonthSelect
                label="Select month"
                value={month === 'all' ? months[0] : month}
                onChange={setMonth}
                months={months}
              />
              <button
                type="button"
                aria-pressed={month === 'all'}
                onClick={() => setMonth(month === 'all' ? months[0] : 'all')}
                className={`rounded-full px-3 py-1.5 text-sm font-medium transition ${
                  month === 'all'
                    ? 'bg-primary text-white'
                    : 'border border-primary-light text-ink/60 hover:text-ink'
                }`}
              >
                All Time
              </button>
            </div>
          </div>
          {/* In/out totals on their own row — centered side by side on
              mobile instead of running inline after "Showing …" */}
          <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm sm:mt-0 sm:justify-end">
            <span className="font-semibold text-income">
              +{formatCurrency(totalIncome)} in
            </span>
            <span className="font-semibold text-expense">
              −{formatCurrency(totalExpense)} out
            </span>
          </div>
        </div>

        {/* Income vs expense + category donut */}
        <div className="grid gap-4 lg:grid-cols-2">
          <ChartCard title="Income vs Expense">
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={summaryData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#A6DEF766" />
                  <XAxis dataKey="name" tick={{ fontFamily: 'Poppins', fontSize: 12 }} />
                  <YAxis tick={{ fontFamily: 'Poppins', fontSize: 11 }} />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(value) => formatCurrency(Number(value))}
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
              <div className="h-64">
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
                      formatter={(value) => formatCurrency(Number(value))}
                    />
                    <Legend wrapperStyle={{ fontFamily: 'Poppins', fontSize: 12 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </ChartCard>
        </div>

        {/* Monthly trend with its own 6-month range picker */}
        <ChartCard
          title={
            <span className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              Monthly Trend (6 months)
              <MonthSelect
                label="Trend start month"
                value={trendStart}
                onChange={setTrendStart}
                months={months}
              />
            </span>
          }
        >
          <p className="mb-2 text-xs text-ink/50">
            {monthLabel(sixMonthWindow(trendStart)[0])} – {monthLabel(sixMonthWindow(trendStart)[5])}
          </p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trendData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#A6DEF766" />
                <XAxis dataKey="name" tick={{ fontFamily: 'Poppins', fontSize: 12 }} />
                <YAxis tick={{ fontFamily: 'Poppins', fontSize: 11 }} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(value) => formatCurrency(Number(value))}
                  labelFormatter={(label, payload) =>
                    payload?.[0]?.payload?.fullLabel ?? label
                  }
                />
                <Legend wrapperStyle={{ fontFamily: 'Poppins', fontSize: 12 }} />
                <Bar dataKey="Income" fill="#30A46C" radius={[6, 6, 0, 0]} />
                <Bar dataKey="Expense" fill="#E5484D" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        {/* Account breakdown + group debts */}
        <div className="grid gap-4 lg:grid-cols-2">
          <ChartCard title="Spending by Account">
            {accountData.length === 0 ? (
              <p className="py-16 text-center text-sm text-ink/50">
                No expenses in this period.
              </p>
            ) : (
              <ul className="divide-y divide-primary-light/40">
                {accountData.map((entry) => (
                  <li key={entry.name} className="flex items-center justify-between px-1 py-3 text-sm">
                    <span className="text-ink">{entry.name}</span>
                    <span className="font-semibold text-expense">
                      {formatCurrency(entry.value)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </ChartCard>

          <section
            aria-label="Group debts"
            className="rounded-card border border-primary-light/60 bg-white p-5 shadow-[0_8px_24px_rgba(17,17,17,0.08)]"
          >
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
              <Users size={18} className="text-primary" />
              Group Debts
            </h2>
            <p className="mt-1 text-xs text-ink/50">Active groups only</p>
            <div className="mt-4 space-y-3">
              {/* You owe — expandable detail */}
              <div className="rounded-2xl bg-accent/10 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-ink/60">You owe</p>
                    <p className="text-lg font-bold text-accent">{formatCurrency(totalOwed)}</p>
                  </div>
                  <button
                    type="button"
                    aria-expanded={showDebtDetails}
                    aria-label="Toggle debt details"
                    onClick={() => setShowDebtDetails((v) => !v)}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-ink/50 transition hover:bg-white/60 hover:text-ink"
                  >
                    <ChevronDown
                      size={18}
                      className={`transition-transform ${showDebtDetails ? 'rotate-180' : ''}`}
                    />
                  </button>
                </div>
                {showDebtDetails && (
                  <div className="mt-2 space-y-1 border-t border-accent/20 pt-2">
                    {myDebts.length === 0 ? (
                      <p className="text-xs text-ink/50">Nothing owed — all settled.</p>
                    ) : (
                      myDebts.map((d) => (
                        <p
                          key={d.groupName}
                          className="flex justify-between text-xs text-ink/60"
                        >
                          <span>{d.groupName}</span>
                          <span className="font-semibold">{formatCurrency(d.amount)}</span>
                        </p>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* Owed to you — shares the same expand state */}
              <div className="rounded-2xl bg-teal/30 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-ink/60">Owed to you</p>
                    <p className="text-lg font-bold text-income">
                      {formatCurrency(totalOwedToMe)}
                    </p>
                  </div>
                </div>
                {showDebtDetails && (
                  <div className="mt-2 space-y-1 border-t border-income/20 pt-2">
                    {owedToMe.length === 0 ? (
                      <p className="text-xs text-ink/50">Nobody owes you right now.</p>
                    ) : (
                      owedToMe.map((d) => (
                        <p
                          key={d.groupName}
                          className="flex justify-between text-xs text-ink/60"
                        >
                          <span>{d.groupName}</span>
                          <span className="font-semibold">{formatCurrency(d.amount)}</span>
                        </p>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>
    </MainLayout>
  )
}
