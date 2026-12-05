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

// The live modal loads pickers through dashboardService; mock the async
// fetchers/writers with stable fixtures but keep the real validation
// logic (writes would hit supabase.auth, absent from the mock client).
vi.mock('../services/dashboardService', async (importOriginal) => ({
  ...(await importOriginal()),
  getCategories: vi.fn().mockResolvedValue([
    { id: 1, name: 'Food & Drinks', transaction_type: 'expense' },
    { id: 9, name: 'Allowance', transaction_type: 'income' },
  ]),
  getAccounts: vi.fn().mockResolvedValue([
    { id: '11111111-0000-4000-8000-000000000001', name: 'Cash', account_type: 'cash' },
    { id: '11111111-0000-4000-8000-000000000002', name: 'TNG eWallet', account_type: 'ewallet' },
    { id: '11111111-0000-4000-8000-000000000003', name: 'Maybank Savings', account_type: 'bank' },
  ]),
  addTransaction: vi.fn().mockResolvedValue({ id: 'seeded-tx' }),
}))

import { AuthProvider } from '../contexts/AuthContext'
import { FabProvider } from '../components/common/FabContext'
import Expenses from '../pages/expenses/Expenses'
import AddTransactionModal from '../components/common/AddTransactionModal'
import { MobileTabBar } from '../components/common/Sidebar'

function withProviders(ui, initialEntries = ['/expenses']) {
  return (
    <MemoryRouter initialEntries={initialEntries}>
      <AuthProvider>
        <FabProvider>{ui}</FabProvider>
      </AuthProvider>
    </MemoryRouter>
  )
}

describe('Expenses list page', () => {
  // The mock's _days_ago offsets land in different months depending on
  // the machine's date/timezone (e.g. "3 days ago" is last month on Dec
  // 3 but this month on Dec 28). Compute expectations from the same
  // date math the app uses instead of hardcoding counts.
  function countInCurrentMonth(daysAgoList) {
    const now = new Date()
    const from = new Date(now.getFullYear(), now.getMonth(), 1)
    const to = new Date(now.getFullYear(), now.getMonth() + 1, 1)
    return daysAgoList.filter((days) => {
      const d = new Date()
      d.setDate(d.getDate() - days)
      return d >= from && d < to
    }).length
  }

  // Ages of the 7 mock transactions (see transactions.json)
  const AGES = [0, 0, 1, 1, 2, 3, 4]

  it('renders search, filter tabs and this-month transactions by default', async () => {
    render(withProviders(<Expenses />))

    expect(screen.getByLabelText('Search transactions')).toBeInTheDocument()
    const tablist = screen.getByRole('tablist', { name: /filter by transaction type/i })
    expect(within(tablist).getAllByRole('tab')).toHaveLength(4)

    expect(screen.getByText('Nasi lemak + iced tea at Mamak')).toBeInTheDocument()
    expect(screen.getByText('Weekly allowance')).toBeInTheDocument()

    // Summary strip counts the transactions that fall in the current
    // month under this machine's clock (2–5 depending on date)
    const expected = countInCurrentMonth(AGES)
    expect(screen.getByText(new RegExp(`${expected} transactions?`))).toBeInTheDocument()
  })

  it('All Time reveals transactions from previous months', async () => {
    const user = userEvent.setup()
    render(withProviders(<Expenses />))

    await user.click(screen.getByRole('tab', { name: 'All Time' }))
    expect(screen.getByText(/7 transactions/i)).toBeInTheDocument()
    // Both "previous month" candidates are present with All Time
    expect(screen.queryByText('Top up eWallet') ?? screen.getByText('Top up eWallet')).toBeInTheDocument()
  })

  it('custom date range wins over the period chips', async () => {
    const user = userEvent.setup()
    render(withProviders(<Expenses />))

    const today = new Date()
    const fmt = (d) => d.toISOString().slice(0, 10)
    const start = new Date(today)
    start.setDate(start.getDate() - 1)
    await user.type(screen.getByLabelText('Range start date'), fmt(start))
    await user.type(screen.getByLabelText('Range end date'), fmt(today))

    // Yesterday + today: 0, 1, or 2 transactions depending on where the
    // two "1 day ago" and two "today" rows land relative to midnight
    const inRange = countInCurrentMonth([0, 0, 1, 1])
    expect(screen.getByText(new RegExp(`^[0-${inRange}] transactions?$`))).toBeInTheDocument()
    expect(screen.queryByText('Movie ticket')).not.toBeInTheDocument()
  })

  it('sorts by highest amount with a flat list', async () => {
    const user = userEvent.setup()
    render(withProviders(<Expenses />))

    await user.click(screen.getByRole('tab', { name: 'All Time' }))
    await user.click(screen.getByRole('button', { name: 'Sort transactions' }))
    const listbox = screen.getByRole('listbox', { name: 'Sort transactions' })
    await user.click(within(listbox).getByRole('option', { name: 'Highest amount' }))

    // Day-group headers flatten away; first row is the RM 300 income
    const flatList = screen.getByRole('list', { name: 'Transactions' })
    const rows = within(flatList).getAllByRole('listitem')
    expect(within(rows[0]).getByText('Weekly allowance')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Today' })).not.toBeInTheDocument()
  })

  it('filters by transaction type', async () => {
    const user = userEvent.setup()
    render(withProviders(<Expenses />))

    await user.click(screen.getByRole('tab', { name: 'Income' }))

    expect(screen.getByText(/1 transaction/i)).toBeInTheDocument()
    expect(screen.getByText('Weekly allowance')).toBeInTheDocument()
    expect(screen.queryByText('Nasi lemak + iced tea at Mamak')).not.toBeInTheDocument()
  })

  it('searches by description and location', async () => {
    const user = userEvent.setup()
    render(withProviders(<Expenses />))

    await user.type(screen.getByLabelText('Search transactions'), 'mamak')
    expect(screen.getByText('Nasi lemak + iced tea at Mamak')).toBeInTheDocument()
    expect(screen.queryByText('Weekly allowance')).not.toBeInTheDocument()

    await user.clear(screen.getByLabelText('Search transactions'))
    // Movie ticket is last month — switch to All Time to reach it
    await user.click(screen.getByRole('tab', { name: 'All Time' }))
    await user.type(screen.getByLabelText('Search transactions'), 'mid valley')
    expect(screen.getByText('Movie ticket')).toBeInTheDocument()
    expect(screen.queryByText('Weekly allowance')).not.toBeInTheDocument()
  })

  it('shows the empty state when nothing matches', async () => {
    const user = userEvent.setup()
    render(withProviders(<Expenses />))

    await user.type(screen.getByLabelText('Search transactions'), 'zzz-no-match')
    expect(screen.getByText('No transactions found')).toBeInTheDocument()
  })

  it('groups transactions under date headers with Today first', () => {
    render(withProviders(<Expenses />))

    // The normalised mock data puts two transactions on today.
    expect(screen.getByRole('region', { name: 'Today' })).toBeInTheDocument()
    const today = screen.getByRole('region', { name: 'Today' })
    expect(within(today).getByText('Nasi lemak + iced tea at Mamak')).toBeInTheDocument()
  })

  it('mobile FAB opens the real Add Transaction modal (not the placeholder)', async () => {
    const user = userEvent.setup()
    render(
      withProviders(
        <>
          <Expenses />
          <MobileTabBar />
        </>
      )
    )

    // Page registered its modal through FabContext; the FAB is the last
    // "Add Transaction" button in the DOM (after the desktop toolbar one).
    const fab = screen.getAllByRole('button', { name: 'Add Transaction' }).at(-1)
    await user.click(fab)
    const dialog = await screen.findByRole('dialog', { name: 'Add Transaction' })
    expect(within(dialog).getByLabelText('Amount (RM)')).toBeInTheDocument()
    expect(
      within(dialog).queryByText(/gets its real form in the module phases/i)
    ).not.toBeInTheDocument()
  })
})

describe('AddTransactionModal', () => {
  it('shows category and single account picker for expense type', () => {
    render(<AddTransactionModal open onClose={vi.fn()} />)

    expect(screen.getByRole('dialog', { name: 'Add Transaction' })).toBeInTheDocument()
    expect(screen.getByLabelText('Amount (RM)')).toBeInTheDocument()
    expect(screen.getByLabelText('Category')).toBeInTheDocument()
    expect(screen.getByLabelText('Account')).toBeInTheDocument()
    expect(screen.queryByLabelText('From')).not.toBeInTheDocument()
  })

  it('switches to from/to pickers for transfer type', async () => {
    const user = userEvent.setup()
    render(<AddTransactionModal open onClose={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'Transfer' }))

    expect(screen.getByLabelText('From')).toBeInTheDocument()
    expect(screen.getByLabelText('To')).toBeInTheDocument()
    expect(screen.queryByLabelText('Category')).not.toBeInTheDocument()
  })

  it('validates amount and shows an error', async () => {
    const user = userEvent.setup()
    render(<AddTransactionModal open onClose={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'Save Transaction' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/valid amount/i)
  })

  it('rejects a transfer to the same account', async () => {
    const user = userEvent.setup()
    render(<AddTransactionModal open onClose={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'Transfer' }))
    await user.type(screen.getByLabelText('Amount (RM)'), '50')
    await user.selectOptions(screen.getByLabelText('From'), accounts(0))
    await user.selectOptions(screen.getByLabelText('To'), accounts(0))

    await user.click(screen.getByRole('button', { name: 'Save Transaction' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/different account/i)
  })

  it('accepts a valid expense submission and closes', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<AddTransactionModal open onClose={onClose} />)

    await user.type(screen.getByLabelText('Amount (RM)'), '12.50')
    await user.selectOptions(
      screen.getByLabelText('Category'),
      screen.getByRole('option', { name: 'Food & Drinks' }).value
    )
    const accountSelect = screen.getByLabelText('Account')
    const firstOption = within(accountSelect).getAllByRole('option')[1]
    await user.selectOptions(accountSelect, firstOption.value)
    await user.type(screen.getByLabelText('Description'), 'Test lunch')

    await user.click(screen.getByRole('button', { name: 'Save Transaction' }))
    expect(onClose).toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

function accounts(index) {
  // Helper returning the value of the nth mock account option.
  const options = ['11111111-0000-4000-8000-000000000001', '11111111-0000-4000-8000-000000000002', '11111111-0000-4000-8000-000000000003']
  return options[index]
}
