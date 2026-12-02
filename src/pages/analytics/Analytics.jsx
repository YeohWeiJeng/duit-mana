/**
 * Analytics page — charts over the user's personal transactions in the
 * mockup theme. The period is chosen as separate Month + Year dropdowns
 * (or All Time); the trend uses the same pickers for its 6-month window
 * start. Group debt details expand independently per section.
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
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ChevronDown, Users } from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import Dropdown from '../../components/common/Dropdown'
import accounts from '../../data/mock/accounts.json'
import categories from '../../data/mock/categories.json'
import { mockTransactions as transactions } from '../../data/mock'
import { getGroups, subscribe, MY_ID } from '../../data/mock/groupStore'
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

/** Year options: the nearest 5 years ending at the newest record (or the
    current year if records are newer), per the team's filter spec. */
function availableYears() {
  const newestRecord = transactions.reduce(
    (max, t) => Math.max(max, new Date(t.transaction_date).getFullYear()),
    0
  )
  const newest = Math.max(newestRecord, new Date().getFullYear())
  const years = []
  for (let y = newest; y > newest - 5; y--) years.push(y)
  return years
}

function monthKey(year, month) {
  return `${year}-${String(month + 1).padStart(2, '0')}`
}

function monthLabel(key) {
  const [year, month] = key.split('-').map(Number)
  return `${MONTHS[month - 1]} ${year}`
}

function shortMonthLabel(key) {
  const [, month] = key.split('-').map(Number)
  return MONTHS[month - 1].slice(0, 3)
}

function monthStart(key) {
  const [year, month] = key.split('-').map(Number)
  return new Date(year, month - 1, 1)
}

function monthEnd(key) {
  const [year, month] = key.split('-').map(Number)
  return new Date(year, month, 1)
}

/** Six consecutive month keys starting at startKey (chronological). */
function sixMonthWindow(startKey) {
  const [year, month] = startKey.split('-').map(Number)
  const keys = []
  for (let i = 0; i < 6; i++) {
    const d = new Date(year, month - 1 + i, 1)
    keys.push(monthKey(d.getFullYear(), d.getMonth()))
  }
  return keys
}

function ChartCard({ title, children }) {
  return (
    <section
      aria-label={typeof title === 'string' ? title : 'Chart'}
      className="rounded-card border border-primary-light/60 bg-white p-5 shadow-[0_8px_24px_rgba(17,17,17,0.08)]"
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
  fontFamily: 'Poppins, sans-serif',
  fontSize: '0.8rem',
}

/** Combined Month+Year pickers sharing one selected month key. */
function MonthYearPicker({ year, month, onYear, onMonth, startLabel }) {
  const years = useMemo(() => availableYears(), [])
  const yearOptions = years.map((y) => ({ value: String(y), label: String(y) }))
  const monthOptions = MONTHS.map((name, index) => ({
    value: String(index),
    label: name,
  }))

  return (
    <div className="flex items-center gap-2">
      {startLabel && (
        <span className="text-xs font-medium text-ink/50">{startLabel}</span>
      )}
      <Dropdown
        label={startLabel ? 'Trend start month' : 'Select month'}
        options={monthOptions}
        value={String(month)}
        onChange={(v) => onMonth(Number(v))}
        minWidth="8.5rem"
      />
      <Dropdown
        label={startLabel ? 'Trend start year' : 'Select year'}
        options={yearOptions}
        value={String(year)}
        onChange={(v) => onYear(Number(v))}
        minWidth="6rem"
        align="right"
      />
    </div>
  )
}

export default function Analytics() {
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth())
  const [trend, setTrend] = useState({
    year: now.getFullYear(),
    month: now.getMonth(),
  })
  const [showOweDetails, setShowOweDetails] = useState(false)
  const [showOwedDetails, setShowOwedDetails] = useState(false)
  const [groups, setGroups] = useState(getGroups)
  useEffect(() => subscribe(setGroups), [])

  const selectedKey = monthKey(year, month)
  const inMonth = (t, key) => {
    const d = new Date(t.transaction_date)
    return d >= monthStart(key) && d < monthEnd(key)
  }

  const periodTx = useMemo(
    () => (month === 'all' ? transactions : transactions.filter((t) => inMonth(t, selectedKey))),
    [selectedKey, month]
  )
  const expenses = useMemo(
    () => periodTx.filter((t) => t.transaction_type === 'expense'),
    [periodTx]
  )
  const income = periodTx.filter((t) => t.transaction_type === 'income')
  const totalExpense = expenses.reduce((s, t) => s + Number(t.amount), 0)
  const totalIncome = income.reduce((s, t) => s + Number(t.amount), 0)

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
    const startKey = monthKey(trend.year, trend.month)
    return sixMonthWindow(startKey).map((key) => ({
      name: shortMonthLabel(key),
      fullLabel: monthLabel(key),
      Income: transactions
        .filter((t) => t.transaction_type === 'income' && inMonth(t, key))
        .reduce((s, t) => s + Number(t.amount), 0),
      Expense: transactions
        .filter((t) => t.transaction_type === 'expense' && inMonth(t, key))
        .reduce((s, t) => s + Number(t.amount), 0),
    }))
  }, [trend])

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

  const trendWindow = sixMonthWindow(monthKey(trend.year, trend.month))

  return (
    <MainLayout title="Analytics">
      <div className="mx-auto max-w-5xl space-y-4">
        {/* Summary strip: pickers, then "Showing …", then in/out */}
        <div className="rounded-card border border-primary-light/60 bg-white p-4 shadow-[0_8px_24px_rgba(17,17,17,0.08)]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <MonthYearPicker
              year={year}
              month={month}
              onYear={setYear}
              onMonth={setMonth}
            />
            <div className="flex items-center gap-2 sm:ml-auto">
              <p className="text-sm text-ink/60">
                Showing:{' '}
                <span className="font-semibold text-ink">{monthLabel(selectedKey)}</span>
              </p>
              <button
                type="button"
                aria-pressed={month === 'all'}
                onClick={() => setMonth(month === 'all' ? now.getMonth() : 'all')}
                className={`rounded-full px-3 py-1.5 text-sm font-medium transition ${
                  month === 'all'
                    ? 'bg-primary text-white'
                    : 'border border-primary-light text-ink/60 hover:text-ink'
                }`}
              >
                All Time
              </button>
            </div>
            {/* Desktop: in/out inline after the Showing words */}
            <p className="hidden text-sm sm:block">
              <span className="font-semibold text-income">
                +{formatCurrency(totalIncome)} in
              </span>{' '}
              <span className="text-ink/40">/</span>{' '}
              <span className="font-semibold text-expense">
                −{formatCurrency(totalExpense)} out
              </span>
            </p>
          </div>

          {/* Mobile: Showing: … row, then centered in | out with separator */}
          <div className="mt-3 border-t border-primary-light/40 pt-3 sm:hidden">
            <p className="text-sm text-ink/60">
              Showing:{' '}
              <span className="font-semibold text-ink">
                {month === 'all' ? 'All time' : monthLabel(selectedKey)}
              </span>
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

        {/* Monthly trend with its own start-month pickers */}
        <ChartCard
          title={
            <span className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-base font-semibold text-ink">
                Monthly Trend (6 months)
              </span>
              <MonthYearPicker
                year={trend.year}
                month={trend.month}
                onYear={(y) => setTrend((t) => ({ ...t, year: y }))}
                onMonth={(m) => setTrend((t) => ({ ...t, month: m }))}
                startLabel="Starting month:"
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
              {/* You owe — own expand button */}
              <div className="rounded-2xl bg-accent/10 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-ink/60">You owe</p>
                    <p className="text-lg font-bold text-accent">{formatCurrency(totalOwed)}</p>
                  </div>
                  <button
                    type="button"
                    aria-expanded={showOweDetails}
                    aria-label="Toggle owed by you details"
                    onClick={() => setShowOweDetails((v) => !v)}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-ink/50 transition hover:bg-white/60 hover:text-ink"
                  >
                    <ChevronDown
                      size={18}
                      className={`transition-transform ${showOweDetails ? 'rotate-180' : ''}`}
                    />
                  </button>
                </div>
                {showOweDetails && (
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

              {/* Owed to you — separate expand button */}
              <div className="rounded-2xl bg-teal/30 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-ink/60">Owed to you</p>
                    <p className="text-lg font-bold text-income">
                      {formatCurrency(totalOwedToMe)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-expanded={showOwedDetails}
                    aria-label="Toggle owed to you details"
                    onClick={() => setShowOwedDetails((v) => !v)}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-ink/50 transition hover:bg-white/60 hover:text-ink"
                  >
                    <ChevronDown
                      size={18}
                      className={`transition-transform ${showOwedDetails ? 'rotate-180' : ''}`}
                    />
                  </button>
                </div>
                {showOwedDetails && (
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
