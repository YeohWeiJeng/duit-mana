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
  it('renders all chart cards, month picker and trend picker', async () => {
    render(withProviders(<Analytics />))

    expect(screen.getByText('Income vs Expense')).toBeInTheDocument()
    expect(screen.getByText('Spending by Category')).toBeInTheDocument()
    expect(screen.getByText('Monthly Trend (6 months)')).toBeInTheDocument()
    expect(screen.getByText('Spending by Account')).toBeInTheDocument()
    expect(screen.getByText('Group Debts')).toBeInTheDocument()

    // Month picker + All Time toggle + trend start picker
    expect(screen.getByLabelText('Select month')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'All Time' })).toBeInTheDocument()
    expect(screen.getByLabelText('Trend start month')).toBeInTheDocument()
    // Recharts renders SVG — verify the chart containers exist
    expect(document.querySelectorAll('.recharts-responsive-container')).toHaveLength(3)
  })

  it('picks a different month and updates totals', async () => {
    const user = userEvent.setup()
    render(withProviders(<Analytics />))

    // All Time includes the RM 300 income
    await user.click(screen.getByRole('button', { name: 'All Time' }))
    expect(screen.getByText(/\+RM 300\.00/)).toBeInTheDocument()

    // Back to a concrete month via the picker (current month is default)
    const picker = screen.getByLabelText('Select month')
    const currentMonth = picker.value
    await user.selectOptions(picker, currentMonth)
    expect(screen.queryByText('All time')).not.toBeInTheDocument()
  })

  it('changes the trend window when the start month changes', async () => {
    const user = userEvent.setup()
    render(withProviders(<Analytics />))

    // The visible 6-month range line updates with the picker
    const rangeBefore = screen.getByText(/–/).textContent
    const picker = screen.getByLabelText('Trend start month')
    await user.selectOptions(picker, picker.options[picker.options.length - 1].value)
    expect(screen.getByText(/–/).textContent).not.toBe(rangeBefore)
  })

  it('expands group debt details listing groups and amounts', async () => {
    const user = userEvent.setup()
    render(withProviders(<Analytics />))

    // Collapsed by default: group names hidden
    expect(screen.queryByText(/Frenz Dinner Club/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Toggle debt details' }))
    // Detail rows list group name and amount as separate cells
    expect(screen.getByText('Frenz Dinner Club')).toBeInTheDocument()
    expect(screen.getAllByText('RM 10.00').length).toBeGreaterThan(0)
    expect(screen.getByText('You owe')).toBeInTheDocument()
    expect(screen.getByText('Owed to you')).toBeInTheDocument()
  })
})
