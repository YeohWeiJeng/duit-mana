/**
 * Analytics page — charts over the user's personal transactions, all in
 * the mockup theme. Period selector filters every chart; the monthly
 * trend always shows the last 6 months regardless of the selection.
 * Demo data comes from the mock transactions (normalised to "now" so the
 * current month always has content). Backend phase swaps the data source.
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
import MainLayout from '../../components/layout/MainLayout'
import { Users } from 'lucide-react'
import accounts from '../../data/mock/accounts.json'
import categories from '../../data/mock/categories.json'
import { mockTransactions as transactions } from '../../data/mock'
import { getGroups, subscribe, MY_ID } from '../../data/mock/groupStore'
import { formatCurrency } from '../../utils/formatCurrency'

const PERIODS = [
  { value: 'this-month', label: 'This Month' },
  { value: 'last-month', label: 'Last Month' },
  { value: 'all', label: 'All Time' },
]

// Theme palette for the category donut (mockup colors first, then fills).
const DONUT_COLORS = [
  '#3E36B0', '#F62088', '#A6DEF7', '#B9DDDF', '#D9D9FF',
  '#111111', '#E5484D', '#30A46C',
]

function startOfToday() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}

function monthStart(offsetMonths = 0) {
  const d = startOfToday()
  d.setDate(1)
  d.setMonth(d.getMonth() + offsetMonths)
  return d
}

function monthEnd(offsetMonths = 0) {
  return monthStart(offsetMonths + 1)
}

function inPeriod(tx, period) {
  const date = new Date(tx.transaction_date)
  if (period === 'all') return true
  if (period === 'this-month') return date >= monthStart(0) && date < monthEnd(0)
  return date >= monthStart(-1) && date < monthEnd(-1)
}

function periodLabel(period) {
  if (period === 'all') return 'All time'
  const d = monthStart(period === 'last-month' ? -1 : 0)
  return d.toLocaleDateString('en-MY', { month: 'long', year: 'numeric' })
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

export default function Analytics() {
  const [period, setPeriod] = useState('this-month')
  const [groups, setGroups] = useState(getGroups)
  useEffect(() => subscribe(setGroups), [])

  const periodTx = useMemo(
    () => transactions.filter((t) => inPeriod(t, period)),
    [period]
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

  // Monthly trend: last 6 months, always (income vs expense)
  const trendData = useMemo(() => {
    const months = []
    for (let i = 5; i >= 0; i--) {
      const from = monthStart(-i)
      const to = monthEnd(-i)
      const inMonth = (t) => {
        const d = new Date(t.transaction_date)
        return d >= from && d < to
      }
      months.push({
        name: from.toLocaleDateString('en-MY', { month: 'short' }),
        Income: transactions
          .filter((t) => t.transaction_type === 'income' && inMonth(t))
          .reduce((s, t) => s + Number(t.amount), 0),
        Expense: transactions
          .filter((t) => t.transaction_type === 'expense' && inMonth(t))
          .reduce((s, t) => s + Number(t.amount), 0),
      })
    }
    return months
  }, [])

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
        {/* Summary strip + period selector */}
        <div className="flex flex-col gap-3 rounded-card border border-primary-light/60 bg-white p-4 shadow-[0_8px_24px_rgba(17,17,17,0.08)] sm:flex-row sm:items-center">
          <p className="text-sm text-ink/60">
            Showing <span className="font-semibold text-ink">{periodLabel(period)}</span> ·{' '}
            <span className="font-semibold text-income">
              +{formatCurrency(totalIncome)}
            </span>{' '}
            in /{' '}
            <span className="font-semibold text-expense">
              −{formatCurrency(totalExpense)}
            </span>{' '}
            out
          </p>
          <div
            role="tablist"
            aria-label="Select period"
            className="flex gap-1 rounded-full bg-primary-light/25 p-1 sm:ml-auto"
          >
            {PERIODS.map((p) => (
              <button
                key={p.value}
                role="tab"
                aria-selected={period === p.value}
                onClick={() => setPeriod(p.value)}
                className={`rounded-full px-3 py-1.5 text-sm font-medium transition ${
                  period === p.value ? 'bg-primary text-white' : 'text-ink/60 hover:text-ink'
                }`}
              >
                {p.label}
              </button>
            ))}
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

        {/* Monthly trend */}
        <ChartCard title="Monthly Trend (last 6 months)">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trendData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#A6DEF766" />
                <XAxis dataKey="name" tick={{ fontFamily: 'Poppins', fontSize: 12 }} />
                <YAxis tick={{ fontFamily: 'Poppins', fontSize: 11 }} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(value) => formatCurrency(Number(value))}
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
              <div className="rounded-2xl bg-accent/10 p-3">
                <p className="text-xs font-medium text-ink/60">You owe</p>
                <p className="text-lg font-bold text-accent">{formatCurrency(totalOwed)}</p>
                {myDebts.map((d) => (
                  <p key={d.groupName} className="text-xs text-ink/60">
                    {d.groupName}: {formatCurrency(d.amount)}
                  </p>
                ))}
              </div>
              <div className="rounded-2xl bg-teal/30 p-3">
                <p className="text-xs font-medium text-ink/60">Owed to you</p>
                <p className="text-lg font-bold text-income">{formatCurrency(totalOwedToMe)}</p>
                {owedToMe.map((d) => (
                  <p key={d.groupName} className="text-xs text-ink/60">
                    {d.groupName}: {formatCurrency(d.amount)}
                  </p>
                ))}
              </div>
              {totalOwed === 0 && totalOwedToMe === 0 && (
                <p className="text-xs text-ink/50">
                  All your active groups are settled up.
                </p>
              )}
            </div>
          </section>
        </div>
      </div>
    </MainLayout>
  )
}
