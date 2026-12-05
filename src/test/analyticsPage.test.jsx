import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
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

// Analytics reads through analyticsService — mock it with fixtures and
// keep the real page logic (period math, debts split) under test.
const THIS_YEAR = new Date().getFullYear()
const tx = (daysAgo, type, amount, categoryName, accountName) => {
  const d = new Date()
  d.setDate(d.getDate() - daysAgo)
  return {
    id: `tx-${daysAgo}-${type}-${amount}`,
    transaction_type: type,
    amount: String(amount),
    transaction_date: d.toISOString(),
    description: `${type} fixture`,
    category_name: categoryName ?? null,
    account_name: accountName ?? null,
    to_account_name: null,
    account_type: null,
  }
}

vi.mock('../services/analyticsService', () => ({
  getTransactions: vi.fn(async () => [
    // Two this-month expenses, one this-month income, plus last-year rows
    tx(1, 'expense', 12.5, 'Food & Drinks', 'Cash'),
    tx(3, 'expense', 45, 'Shopping', 'Maybank'),
    tx(2, 'income', 800, 'Allowance', 'Maybank'),
    // A row from LAST year so the year picker has two options
    tx(400, 'expense', 20, 'Transport', 'Cash'),
  ]),
  getAccountsWithBalances: vi.fn(async () => []),
  getMyGroupBalances: vi.fn(async () => [
    {
      member_id: 'm1', group_id: 'g1', group_name: 'FYP Group 4',
      group_status: 'active', net_balance: '-26.50',
    },
    {
      member_id: 'm2', group_id: 'g2', group_name: 'Dinner Club',
      group_status: 'active', net_balance: '10.00',
    },
    {
      member_id: 'm3', group_id: 'g3', group_name: 'Old Trip',
      group_status: 'closed', net_balance: '-99.00', // excluded: closed
    },
  ]),
}))

import { AuthProvider } from '../contexts/AuthContext'
import Analytics from '../pages/analytics/Analytics'

function withProviders(ui) {
  return (
    <MemoryRouter>
      <AuthProvider>{ui}</AuthProvider>
    </MemoryRouter>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('Analytics page', () => {
  it('renders chart cards and pickers after the live data loads', async () => {
    render(withProviders(<Analytics />))

    expect(await screen.findByText('Income vs Expense')).toBeInTheDocument()
    expect(screen.getByText('Spending by Category')).toBeInTheDocument()
    expect(screen.getByText('Monthly Trend (6 months)')).toBeInTheDocument()
    expect(screen.getByText('Spending by Account')).toBeInTheDocument()
    expect(screen.getByText('Group Debts')).toBeInTheDocument()

    expect(screen.getByLabelText('Select year')).toBeInTheDocument()
    expect(screen.getByLabelText('Trend end month')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'All Time' })).toBeInTheDocument()
    expect(screen.getByText('Ending month:')).toBeInTheDocument()
  })

  it('defaults to the newest year with records ("Showing: the whole of <year>")', async () => {
    render(withProviders(<Analytics />))

    expect(
      await screen.findAllByText(new RegExp(`the whole of ${THIS_YEAR}`))
    ).not.toHaveLength(0)
  })

  it('All Time sums every loaded transaction', async () => {
    const user = userEvent.setup()
    render(withProviders(<Analytics />))
    await screen.findAllByText(new RegExp(`the whole of ${THIS_YEAR}`))

    await user.click(screen.getByRole('button', { name: 'All Time' }))
    // Income total: RM 800 — shown in both desktop and mobile strips
    expect(screen.getAllByText(/[+]RM 800[.]00 in/).length).toBe(2)
    expect(
      screen.getAllByText((_, el) => el?.textContent === 'Showing: All time').length
    ).toBe(2)
    expect(screen.getByRole('button', { name: 'All Time' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  })

  it('year options cover every year having records', async () => {
    const user = userEvent.setup()
    render(withProviders(<Analytics />))
    await screen.findAllByText(new RegExp(`the whole of ${THIS_YEAR}`))

    await user.click(screen.getByLabelText('Select year'))
    const listbox = screen.getByRole('listbox', { name: 'Select year' })
    const options = within(listbox).getAllByRole('option')
    expect(options).toHaveLength(2) // this year + last year fixture
    expect(
      within(listbox).getByRole('option', { name: String(THIS_YEAR) })
    ).toBeInTheDocument()
  })

  it('splits group debts by sign and excludes closed groups', async () => {
    const user = userEvent.setup()
    render(withProviders(<Analytics />))
    await screen.findAllByText(new RegExp(`the whole of ${THIS_YEAR}`))

    expect(screen.getByText('RM 26.50')).toBeInTheDocument() // you owe
    expect(screen.getByText('RM 10.00')).toBeInTheDocument() // owed to you

    // Expand only "You owe" — active group only; closed group hidden
    await user.click(screen.getByRole('button', { name: /toggle owed by you/i }))
    expect(screen.getByText('FYP Group 4')).toBeInTheDocument()
    expect(screen.queryByText('Old Trip')).not.toBeInTheDocument()

    // Expand "Owed to you" separately
    await user.click(screen.getByRole('button', { name: /toggle owed to you/i }))
    expect(screen.getByText('Dinner Club')).toBeInTheDocument()
  })

  it('shows empty zero states when the user has no transactions or groups', async () => {
    const { getTransactions, getMyGroupBalances } = await import('../services/analyticsService')
    getTransactions.mockResolvedValueOnce([])
    getMyGroupBalances.mockResolvedValueOnce([])

    render(withProviders(<Analytics />))

    // Pickers fall back to the current year
    expect(
      await screen.findAllByText(new RegExp(`the whole of ${THIS_YEAR}`))
    ).not.toHaveLength(0)
    expect(screen.getAllByText('RM 0.00').length).toBeGreaterThanOrEqual(2) // debts zero
  })

  it('treats the picked month as the LAST of the six trend months', async () => {
    const user = userEvent.setup()
    render(withProviders(<Analytics />))
    await screen.findAllByText(new RegExp(`the whole of ${THIS_YEAR}`))

    const rangeBefore = screen.getByText(/–/).textContent
    await user.click(screen.getByLabelText('Trend end month'))
    const monthList = screen.getByRole('listbox', { name: 'Trend end month' })
    await user.click(within(monthList).getByRole('option', { name: 'March' }))
    // Default end month is the current month; picking March makes March
    // the 6th month, so the range must now END with "March <year>"
    const after = screen.getByText(/–/).textContent
    expect(after).not.toBe(rangeBefore)
    expect(after).toMatch(new RegExp(`March ${THIS_YEAR}$`))
  })

  it('month picker offers "Whole year" to return to yearly analytics', async () => {
    const user = userEvent.setup()
    render(withProviders(<Analytics />))
    await screen.findAllByText(new RegExp(`the whole of ${THIS_YEAR}`))

    // Pick a month → summary narrows to that month
    await user.click(screen.getByLabelText('Select month'))
    let monthList = screen.getByRole('listbox', { name: 'Select month' })
    await user.click(within(monthList).getByRole('option', { name: 'March' }))
    expect(
      screen.getAllByText((_, el) => el?.textContent === 'Showing: March ' + THIS_YEAR).length
    ).toBe(2)

    // "Whole year" restores the yearly summary
    await user.click(screen.getByLabelText('Select month'))
    monthList = screen.getByRole('listbox', { name: 'Select month' })
    await user.click(within(monthList).getByRole('option', { name: 'Whole year' }))
    expect(
      screen.getAllByText(new RegExp(`the whole of ${THIS_YEAR}`)).length
    ).toBeGreaterThan(0)
  })

  it('shows an error banner with retry when loading fails', async () => {
    const { getTransactions } = await import('../services/analyticsService')
    getTransactions.mockRejectedValueOnce(new Error('network down'))

    render(withProviders(<Analytics />))

    const banner = await screen.findByRole('alert')
    expect(banner).toHaveTextContent('network down')
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })
})
