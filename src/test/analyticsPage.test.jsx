import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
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
  it('renders all chart cards and the period selector', async () => {
    render(withProviders(<Analytics />))

    expect(screen.getByText('Income vs Expense')).toBeInTheDocument()
    expect(screen.getByText('Spending by Category')).toBeInTheDocument()
    expect(screen.getByText('Monthly Trend (last 6 months)')).toBeInTheDocument()
    expect(screen.getByText('Spending by Account')).toBeInTheDocument()
    expect(screen.getByText('Group Debts')).toBeInTheDocument()

    const tablist = screen.getByRole('tablist', { name: /select period/i })
    expect(tablist).toBeInTheDocument()
    // Default period is this month
    expect(screen.getByRole('tab', { name: 'This Month' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    // Recharts renders SVG — verify the chart containers exist
    expect(document.querySelectorAll('.recharts-responsive-container')).toHaveLength(3)
  })

  it('switches period and updates the summary strip', async () => {
    const user = userEvent.setup()
    render(withProviders(<Analytics />))

    const stripBefore = screen.getByText(/showing/i).textContent
    expect(stripBefore).toMatch(/showing/i)

    await user.click(screen.getByRole('tab', { name: 'All Time' }))
    expect(screen.getByRole('tab', { name: 'All Time' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    // All time includes the RM 300 income; the strip must reflect it
    expect(screen.getByText(/\+RM 300\.00/)).toBeInTheDocument()
  })

  it('shows group debts from active groups only', async () => {
    render(withProviders(<Analytics />))

    // Frenz Dinner Club (active): recomputed −10 balance
    expect(
      screen.getAllByText((_, el) => el?.textContent === 'Frenz Dinner Club: RM 10.00').length
    ).toBeGreaterThan(0)
    // The invited Badminton Kaki group must not appear (not joined yet)
    expect(screen.queryByText(/Badminton Kaki/)).not.toBeInTheDocument()
  })
})
