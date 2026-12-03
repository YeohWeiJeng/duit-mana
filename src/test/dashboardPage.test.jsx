import { describe, it, expect, vi } from 'vitest'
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

import { AuthProvider } from '../contexts/AuthContext'
import NotificationPanel from '../components/common/NotificationPanel'
import Navbar from '../components/common/Navbar'
import Dashboard from '../pages/dashboard/Dashboard'
import { formatCurrency } from '../utils/formatCurrency'
import { mockTransactions, mockNotifications } from '../data/mock'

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

    expect(screen.getByText(/shou xian!/i)).toBeInTheDocument()
    expect(screen.getByText('Spent Today')).toBeInTheDocument()

    const startOfToday = new Date()
    startOfToday.setHours(0, 0, 0, 0)
    const todayTotal = mockTransactions
      .filter((t) => t.transaction_type === 'expense')
      .filter((t) => new Date(t.transaction_date) >= startOfToday)
      .reduce((sum, t) => sum + Number(t.amount), 0)
    expect(todayTotal).toBe(15.7)
    expect(screen.getByText(formatCurrency(todayTotal))).toBeInTheDocument()
  })

  it('renders account cards with computed balances', async () => {
    await renderDashboard()

    expect(screen.getByRole('heading', { name: /my accounts/i })).toBeInTheDocument()
    // 150 cash + 300 income - 3.20 expense = 446.80
    expect(screen.getByText(formatCurrency(446.8))).toBeInTheDocument()
    // 85.40 + 100 transfer - 12.50 - 28.00 - 15.90 = 129.00
    expect(screen.getByText(formatCurrency(129))).toBeInTheDocument()
  })

  it('renders the five most recent transactions with signs', async () => {
    await renderDashboard()

    expect(screen.getByRole('heading', { name: /recent transactions/i })).toBeInTheDocument()
    expect(screen.getByText('Nasi lemak + iced tea at Mamak')).toBeInTheDocument()
    expect(screen.getByText('Weekly allowance')).toBeInTheDocument()
    expect(screen.getByText(`+${formatCurrency(300)}`)).toBeInTheDocument()
    expect(screen.getByText(`−${formatCurrency(12.5)}`)).toBeInTheDocument()
    // The transfer (3 days old) ranks 6th, beyond the top-5 cut.
    expect(screen.queryByText('Top up eWallet')).not.toBeInTheDocument()
  })

  it('renders group debts from mock groups', async () => {
    await renderDashboard()

    expect(screen.getByRole('heading', { name: /group debts/i })).toBeInTheDocument()
    // Balance is RECOMPUTED from expenses/repayments (mock stored values
    // are ignored): my share 35, paid 20, repaid out 10, received 5 (Jason).
    expect(screen.getByText('Frenz Dinner Club: ' + formatCurrency(10))).toBeInTheDocument()
  })

  it('notification and drawer entry points render', async () => {
    await renderDashboard()

    expect(screen.getByRole('button', { name: /notifications/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /open menu/i })).toBeInTheDocument()
    await waitFor(() => {})
  })
})
