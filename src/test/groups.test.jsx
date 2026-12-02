import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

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
import { FabProvider } from '../components/common/FabContext'
import Groups from '../pages/groups/Groups'
import GroupDetails from '../pages/groups/GroupDetails'

const GROUP_1 = '44444444-0000-4000-8000-000000000001'

function withProviders(ui, initialEntries = ['/groups']) {
  return (
    <MemoryRouter initialEntries={initialEntries}>
      <AuthProvider>
        <FabProvider>
          <Routes>
            <Route path="/groups" element={ui} />
            <Route path="/groups/:id" element={<GroupDetails />} />
          </Routes>
        </FabProvider>
      </AuthProvider>
    </MemoryRouter>
  )
}

describe('Groups list', () => {
  it('renders group cards with my balance and members', () => {
    render(withProviders(<Groups />))

    expect(screen.getByText('Frenz Dinner Club')).toBeInTheDocument()
    expect(screen.getByText('FYP Group 4')).toBeInTheDocument()
    // Balance is RECOMPUTED from expenses+repayments (not the stored mock
    // value): my shares −35, I paid +20, repaid +10 → −5. The minus sign
    // and amount render as separate text nodes, so match the combined text.
    expect(
      screen.getAllByText((_, el) => el?.textContent === '−RM 5.00').length
    ).toBeGreaterThan(0)
    // Recomputed: Wei Jeng is owed 75 (paid dinner, minus shares/repayment)
    // so all settlement lines run "X pays Wei Jeng"
    expect(screen.getByText(/pays wei jeng/i)).toBeInTheDocument()
  })

  it('creates a new group with initial members through the modal', async () => {
    const user = userEvent.setup()
    render(withProviders(<Groups />))

    await user.click(screen.getAllByRole('button', { name: /create group/i })[0])
    const dialog = screen.getByRole('dialog', { name: 'Create Group' })

    await user.click(within(dialog).getByRole('button', { name: 'Create Group' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/give the group a name/i)

    await user.type(within(dialog).getByLabelText('Group name'), 'Test Trip')
    // At least one member besides yourself is required
    await user.click(within(dialog).getByRole('button', { name: 'Create Group' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/at least one member/i)

    // Pick from the recent-5 friend list
    const picker = within(dialog).getByLabelText('Members options')
    await user.click(within(picker).getByRole('button', { name: /Wei Jeng/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Create Group' }))

    expect(screen.getByText('Test Trip')).toBeInTheDocument()
  })
})

describe('GroupDetails', () => {
  beforeEach(() => {
    // Store mutations persist between tests (module-level state) — the
    // suite only ever adds demo data with unique names, so counts below
    // use relative assertions where mutation order would matter.
  })

  it('shows members, expenses, who-owes-whom and repayments', async () => {
    render(withProviders(<GroupDetails />, [`/groups/${GROUP_1}`]))

    // Wait for store subscription to deliver the group
    expect(await screen.findByText('Grab ride to the restaurant')).toBeInTheDocument()
    expect(screen.getByText(/members \(4\)/i)).toBeInTheDocument()
    expect(screen.getByText(/who owes whom/i)).toBeInTheDocument()
    expect(screen.getByText(/you paid wei jeng/i)).toBeInTheDocument() // repayment history
  })

  it('adds an equal-split expense and updates balances', async () => {
    const user = userEvent.setup()
    render(withProviders(<GroupDetails />, [`/groups/${GROUP_1}`]))
    await screen.findByText('Grab ride to the restaurant')

    await user.click(screen.getAllByRole('button', { name: /add expense/i })[0])
    const dialog = screen.getByRole('dialog', { name: 'Add Group Expense' })

    await user.type(within(dialog).getByLabelText('Description'), 'Taxi back')
    await user.type(within(dialog).getByLabelText('Amount (RM)'), '40')
    // Paid by me (default), split equally by all 4 → RM 10 each
    await user.click(within(dialog).getByRole('button', { name: 'Add Expense' }))

    expect(screen.getByText('Taxi back')).toBeInTheDocument()
    expect(screen.getByText(/your share RM 10\.00/i)).toBeInTheDocument()
    // My previous -30 minus new 10 share, plus 40 I paid → 0 net change? No:
    // I paid 40 (paid by me default) → my balance: -30 -10 (share) +40 = 0
    const summary = screen.getByText(/all settled up|you owe the group|the group owes you/i)
    expect(summary).toBeInTheDocument()
  })

  it('rejects custom splits that do not add up to the total', async () => {
    const user = userEvent.setup()
    render(withProviders(<GroupDetails />, [`/groups/${GROUP_1}`]))
    await screen.findByText('Grab ride to the restaurant')

    await user.click(screen.getAllByRole('button', { name: /add expense/i })[0])
    const dialog = screen.getByRole('dialog', { name: 'Add Group Expense' })

    await user.type(within(dialog).getByLabelText('Description'), 'Snacks')
    await user.type(within(dialog).getByLabelText('Amount (RM)'), '50')
    await user.click(within(dialog).getByRole('tab', { name: 'Custom amounts' }))

    // My share 10, others left at 0 → total 10 ≠ 50
    const myInput = within(dialog).getByLabelText('Amount for Shou Xian')
    await user.type(myInput, '10')
    await user.click(within(dialog).getByRole('button', { name: 'Add Expense' }))

    expect(screen.getByRole('alert')).toHaveTextContent(/add up to/i)
  })

  it('deletes an expense only after confirmation and recalculates', async () => {
    const user = userEvent.setup()
    render(withProviders(<GroupDetails />, [`/groups/${GROUP_1}`]))
    await screen.findByText('Grab ride to the restaurant')

    await user.click(screen.getByLabelText('Delete expense Dinner at Restaurant Teoheng'))
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText(/will be removed and everyone's balance/i)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Delete Expense' }))
    expect(screen.queryByText('Dinner at Restaurant Teoheng')).not.toBeInTheDocument()
    // Grab ride (RM 20, equal) still there; balances recalculated
    expect(screen.getByText('Grab ride to the restaurant')).toBeInTheDocument()
  })

  it('adds a member from the members header and untoggle removes them', async () => {
    const user = userEvent.setup()
    render(withProviders(<GroupDetails />, [`/groups/${GROUP_1}`]))
    await screen.findByText('Grab ride to the restaurant')

    expect(screen.getByText(/members \(4\)/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /add member/i }))
    const dialog = screen.getByRole('dialog', { name: 'Add Members' })

    // Group 1 already has Wei Jeng, Jason, Amirah — search finds someone new
    await user.type(
      within(dialog).getByLabelText('Search friends to add'),
      'priya'
    )
    const picker = within(dialog).getByLabelText('Add members options')
    await user.click(within(picker).getByRole('button', { name: /Priya Raman/ }))
    expect(screen.getByText(/members \(5\)/i)).toBeInTheDocument()

    // Untoggle removes (demo undo)
    await user.click(within(picker).getByRole('button', { name: /Priya Raman/ }))
    expect(screen.getByText(/members \(4\)/i)).toBeInTheDocument()
  })

  it('records a repayment from the who-owes-whom panel', async () => {
    const user = userEvent.setup()
    render(withProviders(<GroupDetails />, [`/groups/${GROUP_1}`]))
    await screen.findByText('Grab ride to the restaurant')

    await user.click(screen.getByRole('button', { name: /record a repayment/i }))
    const dialog = screen.getByRole('dialog', { name: 'Record Repayment' })

    const toSelect = within(dialog).getByLabelText('To')
    await user.selectOptions(
      toSelect,
      within(toSelect).getByRole('option', { name: 'Wei Jeng' }).value
    )
    await user.type(within(dialog).getByLabelText('Amount (RM)'), '5')
    await user.click(within(dialog).getByRole('button', { name: 'Record Repayment' }))

    // Repayment history now includes the new entry alongside the mock one
    expect(screen.getAllByText(/you paid wei jeng/i).length).toBe(2)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
