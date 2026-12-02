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
  it('renders chart cards, separate month/year pickers and All Time', async () => {
    render(withProviders(<Analytics />))

    expect(screen.getByText('Income vs Expense')).toBeInTheDocument()
    expect(screen.getByText('Spending by Category')).toBeInTheDocument()
    expect(screen.getByText('Monthly Trend (6 months)')).toBeInTheDocument()
    expect(screen.getByText('Spending by Account')).toBeInTheDocument()
    expect(screen.getByText('Group Debts')).toBeInTheDocument()

    // Two sets of pickers: summary + trend, each with month and year
    expect(screen.getAllByLabelText('Select month')).toHaveLength(1)
    expect(screen.getAllByLabelText('Select year')).toHaveLength(1)
    expect(screen.getByLabelText('Trend start month')).toBeInTheDocument()
    expect(screen.getByLabelText('Trend start year')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'All Time' })).toBeInTheDocument()
    // Starting-month label on the trend pickers
    expect(screen.getByText('Starting month:')).toBeInTheDocument()
    // Three chart containers
    expect(document.querySelectorAll('.recharts-responsive-container')).toHaveLength(3)
  })

  it('toggles All Time and shows all-time totals', async () => {
    const user = userEvent.setup()
    render(withProviders(<Analytics />))

    await user.click(screen.getByRole('button', { name: 'All Time' }))
    expect(screen.getAllByText(/[+]RM 300[.]00 in/).length).toBe(2) // desktop + mobile strips
    // Button becomes active; clicking again returns to the current month
    expect(screen.getByRole('button', { name: 'All Time' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  })

  it('year options are the nearest 5 years', async () => {
    const user = userEvent.setup()
    render(withProviders(<Analytics />))

    await user.click(screen.getByLabelText('Select year'))
    const listbox = screen.getByRole('listbox', { name: 'Select year' })
    const options = within(listbox).getAllByRole('option')
    expect(options).toHaveLength(5)
    const now = new Date().getFullYear()
    expect(within(listbox).getByRole('option', { name: String(now) })).toBeInTheDocument()
    expect(
      within(listbox).getByRole('option', { name: String(now - 4) })
    ).toBeInTheDocument()
  })

  it('changes the trend window via the start-month pickers', async () => {
    const user = userEvent.setup()
    render(withProviders(<Analytics />))

    const rangeBefore = screen.getByText(/–/).textContent
    // Move the trend start back a year
    await user.click(screen.getByLabelText('Trend start year'))
    const yearList = screen.getByRole('listbox', { name: 'Trend start year' })
    await user.click(
      within(yearList).getByRole('option', {
        name: String(new Date().getFullYear() - 1),
      })
    )
    expect(screen.getByText(/–/).textContent).not.toBe(rangeBefore)
  })

  it('expands You owe and Owed to you details independently', async () => {
    const user = userEvent.setup()
    render(withProviders(<Analytics />))

    // Collapsed by default
    expect(screen.queryByText('Frenz Dinner Club')).not.toBeInTheDocument()

    // Expand only "You owe"
    await user.click(screen.getByRole('button', { name: /toggle owed by you/i }))
    expect(screen.getByText('Frenz Dinner Club')).toBeInTheDocument()
    // "Owed to you" still collapsed (shows its empty state only when open)
    expect(screen.queryByText('Nobody owes you right now.')).not.toBeInTheDocument()

    // Expand "Owed to you" separately
    await user.click(screen.getByRole('button', { name: /toggle owed to you/i }))
    expect(screen.getByText('Nobody owes you right now.')).toBeInTheDocument()
  })
})

