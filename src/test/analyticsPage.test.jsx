import { describe, it, expect, vi } from 'vitest'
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

import { AuthProvider } from '../contexts/AuthContext'
import Analytics from '../pages/analytics/Analytics'

function withProviders(ui) {
  return (
    <MemoryRouter>
      <AuthProvider>{ui}</AuthProvider>
    </MemoryRouter>
  )
}

describe('Analytics page', () => {
  it('renders chart cards, year→month pickers and All Time', () => {
    render(withProviders(<Analytics />))

    expect(screen.getByText('Income vs Expense')).toBeInTheDocument()
    expect(screen.getByText('Spending by Category')).toBeInTheDocument()
    expect(screen.getByText('Monthly Trend (6 months)')).toBeInTheDocument()
    expect(screen.getByText('Spending by Account')).toBeInTheDocument()
    expect(screen.getByText('Group Debts')).toBeInTheDocument()

    // Year first, month second — both for summary and trend
    expect(screen.getByLabelText('Select year')).toBeInTheDocument()
    expect(screen.getByLabelText('Select month')).toBeInTheDocument()
    expect(screen.getByLabelText('Trend start year')).toBeInTheDocument()
    expect(screen.getByLabelText('Trend start month')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'All Time' })).toBeInTheDocument()
    expect(screen.getByText('Starting month:')).toBeInTheDocument()
    expect(document.querySelectorAll('.recharts-responsive-container')).toHaveLength(3)
  })

  it('defaults to whole-year summary with "Showing: the whole of <year>"', () => {
    render(withProviders(<Analytics />))

    const year = new Date().getFullYear()
    expect(screen.getAllByText(new RegExp(`the whole of ${year}`)).length).toBeGreaterThan(0)
  })

  it('All Time shows every transaction across all years', async () => {
    const user = userEvent.setup()
    render(withProviders(<Analytics />))

    await user.click(screen.getByRole('button', { name: 'All Time' }))
    // +RM 300 in appears in both desktop and mobile strips
    expect(screen.getAllByText(/[+]RM 300[.]00 in/).length).toBe(2)
    // "Showing" strips exist in both desktop and mobile blocks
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

    await user.click(screen.getByLabelText('Select year'))
    const listbox = screen.getByRole('listbox', { name: 'Select year' })
    // Mock records live in the current year only (normalized _days_ago)
    const options = within(listbox).getAllByRole('option')
    expect(options.length).toBeGreaterThanOrEqual(1)
    expect(
      within(listbox).getByRole('option', { name: String(new Date().getFullYear()) })
    ).toBeInTheDocument()
  })

  it('expands You owe and Owed to you independently with multiple groups', async () => {
    const user = userEvent.setup()
    render(withProviders(<Analytics />))

    // Collapsed by default
    expect(screen.queryByText('Frenz Dinner Club')).not.toBeInTheDocument()
    expect(screen.queryByText('FYP Group 4')).not.toBeInTheDocument()

    // Expand only "You owe" — both owed groups listed
    await user.click(screen.getByRole('button', { name: /toggle owed by you/i }))
    expect(screen.getByText('Frenz Dinner Club')).toBeInTheDocument()
    expect(screen.getByText('FYP Group 4')).toBeInTheDocument()
    // "Owed to you" still collapsed
    expect(screen.queryByText('Nobody owes you right now.')).not.toBeInTheDocument()

    // Expand "Owed to you" separately
    await user.click(screen.getByRole('button', { name: /toggle owed to you/i }))
    expect(screen.getByText('Nobody owes you right now.')).toBeInTheDocument()
  })

  it('changes the trend window via the start-month picker', async () => {
    const user = userEvent.setup()
    render(withProviders(<Analytics />))

    const rangeBefore = screen.getByText(/–/).textContent
    await user.click(screen.getByLabelText('Trend start month'))
    const monthList = screen.getByRole('listbox', { name: 'Trend start month' })
    await user.click(within(monthList).getByRole('option', { name: 'January' }))
    expect(screen.getByText(/–/).textContent).not.toBe(rangeBefore)
  })
})
