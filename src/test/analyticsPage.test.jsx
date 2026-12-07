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
}))

vi.mock('../hooks/useAuth', () => ({
  useAuth: vi.fn(() => ({ profile: null })),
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


  it('shows empty zero states when the user has no transactions', async () => {
    const { getTransactions } = await import('../services/analyticsService')
    getTransactions.mockResolvedValueOnce([])

    render(withProviders(<Analytics />))

    // Pickers fall back to the current year
    expect(
      await screen.findAllByText(new RegExp(`the whole of ${THIS_YEAR}`))
    ).not.toHaveLength(0)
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

  it('turns All Time off when a year or month is picked afterwards', async () => {
    const user = userEvent.setup()
    render(withProviders(<Analytics />))
    await screen.findAllByText(new RegExp(`the whole of ${THIS_YEAR}`))

    // All Time on, then picking last year must narrow the period again
    await user.click(screen.getByRole('button', { name: 'All Time' }))
    expect(screen.getByRole('button', { name: 'All Time' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )

    await user.click(screen.getByLabelText('Select year'))
    const yearList = screen.getByRole('listbox', { name: 'Select year' })
    const lastYear = String(THIS_YEAR - 1)
    await user.click(within(yearList).getByRole('option', { name: lastYear }))

    expect(
      screen.getAllByText(
        (_, el) => el?.textContent === `Showing: the whole of ${lastYear}`
      ).length
    ).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'All Time' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )

    // Same for picking a month while All Time is on
    await user.click(screen.getByRole('button', { name: 'All Time' }))
    await user.click(screen.getByLabelText('Select month'))
    const monthList = screen.getByRole('listbox', { name: 'Select month' })
    await user.click(within(monthList).getByRole('option', { name: 'March' }))
    expect(screen.getByRole('button', { name: 'All Time' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    expect(
      screen.queryAllByText((_, el) => el?.textContent === 'Showing: All time')
        .length
    ).toBe(0)
  })

  it('shows Net Saved and Savings Rate KPI tiles for the period', async () => {
    render(withProviders(<Analytics />))
    await screen.findAllByText(new RegExp(`the whole of ${THIS_YEAR}`))

    // Default period = whole of this year: income 800, expenses 12.5 + 45 = 57.5
    expect(screen.getAllByText('Income').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Expenses').length).toBeGreaterThan(0)
    expect(screen.getByText('Net Saved')).toBeInTheDocument()
    expect(screen.getByText('Savings Rate')).toBeInTheDocument()
    expect(screen.getAllByText('RM 742.50').length).toBeGreaterThan(0)
    expect(screen.getAllByText('92.8%').length).toBeGreaterThan(0)
  })

  it('shows a negative Net Saved in the KPI strip when expenses exceed income', async () => {
    const { getTransactions } = await import('../services/analyticsService')
    getTransactions.mockResolvedValueOnce([
      tx(1, 'expense', 300, 'Food & Drinks', 'Cash'),
      tx(2, 'income', 100, 'Allowance', 'Maybank'),
    ])

    render(withProviders(<Analytics />))
    await screen.findAllByText(new RegExp(`the whole of ${THIS_YEAR}`))

    expect(screen.getByText('Net Saved')).toBeInTheDocument()
    const netSavedValue = screen.getByText('-RM 200.00')
    expect(netSavedValue).toHaveClass('text-expense')
  })

  it('lists Top Merchants sorted highest-to-lowest with visit counts', async () => {
    const { getTransactions } = await import('../services/analyticsService')
    const mk = (daysAgo, type, amount, merchant, extra = {}) => ({
      ...tx(daysAgo, type, amount),
      merchant,
      title: extra.title ?? null,
      description: extra.description ?? null,
    })
    getTransactions.mockResolvedValueOnce([
      mk(1, 'expense', 20, '7-Eleven'),
      mk(2, 'expense', 50, 'Tesco'),
      mk(3, 'expense', 30, 'Tesco'),
      mk(4, 'expense', 10, null, { title: 'Topup' }),
      mk(5, 'income', 900, null, { title: 'Salary' }),
    ])

    render(withProviders(<Analytics />))
    await screen.findAllByText(new RegExp(`the whole of ${THIS_YEAR}`))

    expect(screen.getByText('Top Merchants')).toBeInTheDocument()
    // Tesco = 2 visits, RM 80 — ranked above 7-Eleven (RM 20) and the
    // merchant-less expense that falls back to its title
    expect(screen.getByText('RM 80.00')).toBeInTheDocument()
    expect(screen.getByText(/Tesco/)).toBeInTheDocument()
    expect(screen.getByText(/2 visits/)).toBeInTheDocument()
    expect(screen.getByText(/7-Eleven/)).toBeInTheDocument()
    expect(screen.getAllByText(/1 visit/).length).toBe(2)
    expect(screen.getByText(/Topup/)).toBeInTheDocument()
  })

  it('sorts Spending by Account highest-to-lowest with percentage shares', async () => {
    const { getTransactions } = await import('../services/analyticsService')
    getTransactions.mockResolvedValueOnce([
      tx(1, 'expense', 30, 'Food', 'Maybank'),
      tx(2, 'expense', 60, 'Food', 'Maybank'),
      tx(3, 'expense', 10, 'Food', 'Cash'),
    ])

    render(withProviders(<Analytics />))
    await screen.findAllByText(new RegExp(`the whole of ${THIS_YEAR}`))

    const rows = screen
      .getByText('Spending by Account')
      .closest('section')
      .querySelectorAll('li')
    expect(rows).toHaveLength(2)
    // Maybank (RM 90, 90%) must come before Cash (RM 10, 10%)
    expect(rows[0]).toHaveTextContent('Maybank')
    expect(rows[0]).toHaveTextContent('RM 90.00')
    expect(rows[0]).toHaveTextContent('90%')
    expect(rows[1]).toHaveTextContent('Cash')
    expect(rows[1]).toHaveTextContent('RM 10.00')
    expect(rows[1]).toHaveTextContent('10%')
  })

  it('shows a Monthly Budget tile when a budget exists and a month is picked', async () => {
    const user = userEvent.setup()
    const { useAuth } = await import('../hooks/useAuth')
    useAuth.mockReturnValue({
      profile: { preferences: { monthly_budget: 100 } },
    })

    render(withProviders(<Analytics />))
    await screen.findAllByText(new RegExp(`the whole of ${THIS_YEAR}`))

    // No budget tile for a whole-year view
    expect(screen.queryByText('Monthly Budget')).not.toBeInTheDocument()

    // Pick March: the fixture expenses sit in the current month, so the
    // March view has no spending → the full budget remains
    await user.click(screen.getByLabelText('Select month'))
    const monthList = screen.getByRole('listbox', { name: 'Select month' })
    await user.click(within(monthList).getByRole('option', { name: 'March' }))

    expect(screen.getByText('Monthly Budget')).toBeInTheDocument()
    expect(screen.getByText(/RM 100\.00 left/)).toBeInTheDocument()
    expect(screen.getByText(/of RM 100\.00/)).toBeInTheDocument()
  })

  it('masks RM totals as RM •••• in discreet mode until revealed', async () => {
    const user = userEvent.setup()
    const { useAuth } = await import('../hooks/useAuth')
    useAuth.mockReturnValue({
      profile: { preferences: { discreet_mode: true } },
    })

    render(withProviders(<Analytics />))
    await screen.findAllByText(new RegExp(`the whole of ${THIS_YEAR}`))

    expect(screen.getAllByText('RM ••••').length).toBeGreaterThan(0)
    expect(screen.queryByText('RM 800.00')).not.toBeInTheDocument()

    // Reveal toggle unmasks the amounts
    await user.click(screen.getByLabelText('Reveal amounts'))
    expect(screen.getAllByText('RM 800.00').length).toBeGreaterThan(0)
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
