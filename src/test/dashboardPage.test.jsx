import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signOut: vi.fn(),
    },
  },
}))

// Dashboard reads through analyticsService — fixtures with a fixed
// clock-relative "today" so spend/trend math is assertable.
const daysAgo = (n, hour = 12) => {
  const d = new Date()
  d.setDate(d.getDate() - n)
  d.setHours(hour, 30, 0, 0)
  return d.toISOString()
}

const ACCOUNTS = [
  { id: 'a-cash', name: 'Cash', account_type: 'cash', opening_balance: '150.00' },
  { id: 'a-tng', name: 'TNG eWallet', account_type: 'ewallet', opening_balance: '85.40' },
  { id: 'a-bank', name: 'Maybank', account_type: 'bank', opening_balance: '2300.00' },
]

const TXS = [
  // Today: mamak 12.50 (cash) + bus 3.20 (tng) → spentToday 15.70
  { id: 't1', transaction_type: 'expense', amount: '12.50', description: 'Nasi lemak + iced tea at Mamak', transaction_date: daysAgo(0, 9), category_name: 'Food & Drinks', account_id: 'a-cash', account_name: 'Cash', to_account_name: null },
  { id: 't2', transaction_type: 'expense', amount: '3.20', description: 'Bus fare', transaction_date: daysAgo(0, 8), category_name: 'Transport', account_id: 'a-tng', account_name: 'TNG eWallet', to_account_name: null },
  // This week, not today: groceries
  { id: 't3', transaction_type: 'expense', amount: '28.00', description: 'Groceries', transaction_date: daysAgo(2), category_name: 'Food & Drinks', account_id: 'a-cash', account_name: 'Cash', to_account_name: null },
  // Income this month (bank) → balance math
  { id: 't4', transaction_type: 'income', amount: '300.00', description: 'Weekly allowance', transaction_date: daysAgo(1), category_name: 'Allowance', account_id: 'a-bank', account_name: 'Maybank', to_account_name: null },
  // Transfer cash → bank
  { id: 't5', transaction_type: 'transfer', amount: '100.00', description: 'Top up bank account', transaction_date: daysAgo(3), category_name: null, account_id: 'a-cash', account_name: 'Cash', to_account_id: 'a-bank', to_account_name: 'Maybank' },
  // Older expense beyond the top-5 cut
  { id: 't6', transaction_type: 'expense', amount: '15.90', description: 'Movie ticket', transaction_date: daysAgo(6), category_name: 'Entertainment', account_id: 'a-tng', account_name: 'TNG eWallet', to_account_name: null },
]

const GROUP_BALANCES = [
  { member_id: 'm1', group_id: 'g1', group_name: 'Frenz Dinner Club', group_status: 'active', net_balance: '-10.00' },
  { member_id: 'm2', group_id: 'g2', group_name: 'FYP Group 4', group_status: 'active', net_balance: '26.50' },
  { member_id: 'm3', group_id: 'g3', group_name: 'Old Trip', group_status: 'closed', net_balance: '-5.00' },
]

vi.mock('../services/analyticsService', () => ({
  getTransactions: vi.fn(async () => TXS),
  getAccountsWithBalances: vi.fn(async () => ACCOUNTS),
  getMyGroupBalances: vi.fn(async () => GROUP_BALANCES),
}))

import { AuthProvider } from '../contexts/AuthContext'
import NotificationPanel from '../components/common/NotificationPanel'
import Navbar from '../components/common/Navbar'
import Dashboard from '../pages/dashboard/Dashboard'
import { formatCurrency } from '../utils/formatCurrency'
import { mockNotifications } from '../data/mock'

function withProviders(ui, initialEntries = ['/']) {
  return (
    <MemoryRouter initialEntries={initialEntries}>
      <AuthProvider>{ui}</AuthProvider>
    </MemoryRouter>
  )
}

// The auth context resolves the (mocked) session asynchronously, so wait
// for a page-specific element to appear before asserting the rest.
async function renderDashboard() {
  render(withProviders(<Dashboard />))
  await screen.findByText('Spent Today')
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('NotificationPanel', () => {
  it('renders mock notifications with unread count', () => {
    render(
      <MemoryRouter>
        <NotificationPanel open />
      </MemoryRouter>
    )

    expect(screen.getByRole('dialog', { name: 'Notifications' })).toBeInTheDocument()
    const unread = mockNotifications.filter((n) => !n.is_read).length
    expect(screen.getByText(`${unread} new`)).toBeInTheDocument()
    expect(screen.getByText(/Siti Nurhaliza wants to be your friend/i)).toBeInTheDocument()
    expect(screen.getByText(/Wei Jeng added/i)).toBeInTheDocument()
  })

  it('notification rows link to their module pages', () => {
    render(
      <MemoryRouter>
        <NotificationPanel open />
      </MemoryRouter>
    )

    const friendLink = screen.getByRole('link', { name: /Siti Nurhaliza wants to be your friend/i })
    expect(friendLink).toHaveAttribute('href', '/friends')
    const groupLink = screen.getByRole('link', { name: /Wei Jeng added/i })
    expect(groupLink).toHaveAttribute('href', '/groups')
  })

  it('renders nothing when closed', () => {
    render(<NotificationPanel open={false} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('bell button toggles the panel open', async () => {
    const user = userEvent.setup()
    render(withProviders(<Navbar title="Dashboard" />))

    expect(screen.queryByRole('dialog', { name: 'Notifications' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /notifications/i }))
    expect(screen.getByRole('dialog', { name: 'Notifications' })).toBeInTheDocument()
  })
})

describe('Dashboard', () => {
  it('renders the greeting, hero card and today total', async () => {
    await renderDashboard()

    expect(screen.getByText('Spent Today')).toBeInTheDocument()
    // 12.50 mamak + 3.20 bus today
    // On Mondays, startOfWeek == startOfToday, so the "This Week" card
    // shows the same value — query all matches and assert the hero's
    // giant figure is among them.
    const matches = screen.getAllByText(formatCurrency(15.7))
    expect(matches.length).toBeGreaterThan(0)
    expect(matches.some((el) => el.className.includes('text-4xl'))).toBe(true)
  })

  it('renders account cards with computed balances', async () => {
    await renderDashboard()

    expect(screen.getByRole('heading', { name: /my accounts/i })).toBeInTheDocument()
    // Cash: 150 − 12.50 − 28 − 100(transfer out) = 9.50
    expect(screen.getByText(formatCurrency(9.5))).toBeInTheDocument()
    // TNG: 85.40 − 3.20 − 15.90 = 66.30
    expect(screen.getByText(formatCurrency(66.3))).toBeInTheDocument()
    // Maybank: 2300 + 300 + 100(transfer in) = 2700
    expect(screen.getByText(formatCurrency(2700))).toBeInTheDocument()
    // Total = 9.50 + 66.30 + 2700 = 2775.80
    expect(screen.getByText(formatCurrency(2775.8))).toBeInTheDocument()
  })

  it('renders the five most recent transactions with signs', async () => {
    await renderDashboard()

    expect(screen.getByRole('heading', { name: /recent transactions/i })).toBeInTheDocument()
    expect(screen.getByText('Nasi lemak + iced tea at Mamak')).toBeInTheDocument()
    expect(screen.getByText('Weekly allowance')).toBeInTheDocument()
    expect(screen.getByText(`+${formatCurrency(300)}`)).toBeInTheDocument()
    expect(screen.getByText(`−${formatCurrency(12.5)}`)).toBeInTheDocument()
    // The 6-day-old movie ticket ranks 6th, beyond the top-5 cut.
    expect(screen.queryByText('Movie ticket')).not.toBeInTheDocument()
  })

  it('splits group debts by sign and shows the closed-unsettled hint', async () => {
    await renderDashboard()

    expect(screen.getByRole('heading', { name: /group debts/i })).toBeInTheDocument()
    // Debt rows render as name + amount in separate spans
    const findDebtRow = (name, amount) =>
      screen.getAllByText((_, el) =>
        el?.tagName === 'P' &&
        el?.textContent === `${name}${formatCurrency(amount)}`
      )
    expect(findDebtRow('Frenz Dinner Club', 10).length).toBeGreaterThan(0)
    expect(findDebtRow('FYP Group 4', 26.5).length).toBeGreaterThan(0)
    expect(
      screen.getByText(/Including .* unsettled in\s*closed groups/i)
    ).toBeInTheDocument()
  })

  it('shows an error banner with retry when loading fails', async () => {
    const { getTransactions } = await import('../services/analyticsService')
    getTransactions.mockRejectedValueOnce(new Error('network down'))

    render(withProviders(<Dashboard />))

    const banner = await screen.findByRole('alert')
    expect(banner).toHaveTextContent('network down')
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('notification and drawer entry points render', async () => {
    await renderDashboard()

    expect(screen.getByRole('button', { name: /notifications/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /open menu/i })).toBeInTheDocument()
    await waitFor(() => {})
  })
})
