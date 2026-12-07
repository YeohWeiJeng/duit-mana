import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signOut: vi.fn(),
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: 'test-user-id' } },
      }),
    },
    from: vi.fn(() => {
      const builder = {}
      const promise = Promise.resolve({ data: [], error: null })
      for (const m of ['select', 'eq', 'order', 'insert', 'update', 'delete']) {
        builder[m] = vi.fn(() => builder)
      }
      builder.then = promise.then.bind(promise)
      return builder
    }),
  },
}))

// Mock the data layer, not the components: these tests verify UI behavior
// (filters, sorting, grouping, validation, submit flow) against a fixed
// dataset that mirrors what Supabase returns.
import accountsData from '../data/mock/accounts.json'
import categoriesData from '../data/mock/categories.json'
import { mockTransactions } from '../data/mock'

const { getTransactions, voidTransaction, getCategories, addTransaction } =
  vi.hoisted(() => ({
    getTransactions: vi.fn(),
    voidTransaction: vi.fn(),
    getCategories: vi.fn(),
    addTransaction: vi.fn(),
  }))

vi.mock('../services/expenseService', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    getTransactions,
    voidTransaction,
    getCategories,
    addTransaction,
  }
})

const { getAccounts } = vi.hoisted(() => ({ getAccounts: vi.fn() }))
vi.mock('../services/accountService', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, getAccounts }
})

// The Dashboard's copy of the modal on main uses dashboardService; stub it
// too so any test rendering both paths gets stable fixtures.
vi.mock('../services/dashboardService', async (importOriginal) => ({
  ...(await importOriginal()),
  getCategories,
  getAccounts,
  addTransaction,
}))

beforeEach(() => {
  getTransactions.mockReset().mockResolvedValue(enriched(mockTransactions))
  getAccounts.mockReset().mockResolvedValue(accountsData)
  getCategories.mockReset().mockResolvedValue(categoriesData)
  voidTransaction.mockReset().mockResolvedValue()
  addTransaction.mockReset().mockResolvedValue({})
})

import { AuthProvider } from '../contexts/AuthContext'
import { FabProvider } from '../components/common/FabContext'
import Expenses from '../pages/expenses/Expenses'
import AddTransactionModal from '../components/common/AddTransactionModal'
import { toTransactionRow } from '../services/expenseService'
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

// Categories/accounts joined names for the mock transactions: the page
// now reads names via the nested joins (tx.categories.name, tx.accounts.name),
// so enrich the mock rows the same way the service select does.
function enriched(txs) {
  return txs.map((t) => ({
    ...t,
    // The mock predates the title/description split: its description
    // doubles as the required title now (drop the duplicate so text
    // queries match exactly one element).
    title: t.title ?? t.description,
    description: '',
    // The mock predates the merchant rename: its location field now
    // carries the merchant concept.
    merchant: t.merchant ?? t.location,
    categories: categoriesData.find((c) => c.id === t.category_id) ?? null,
    accounts: accountsData.find((a) => a.id === t.account_id) ?? null,
    to_account: accountsData.find((a) => a.id === t.to_account_id) ?? null,
  }))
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

  it('renders search, filter tabs and all transactions by default (All Time)', async () => {
    render(withProviders(<Expenses />))
    await screen.findByText('Nasi lemak + iced tea at Mamak')

    expect(screen.getByLabelText('Search transactions')).toBeInTheDocument()
    const tablist = screen.getByRole('tablist', { name: /filter by transaction type/i })
    expect(within(tablist).getAllByRole('tab')).toHaveLength(4)

    expect(screen.getByText('Weekly allowance')).toBeInTheDocument()

    // All Time is the default period: every mock transaction shows
    expect(screen.getByText(/7 transactions/i)).toBeInTheDocument()
  })

  it('All Time reveals transactions from previous months', async () => {
    const user = userEvent.setup()
    render(withProviders(<Expenses />))
    await screen.findByText('Nasi lemak + iced tea at Mamak')

    await user.click(screen.getByRole('tab', { name: 'All Time' }))
    expect(screen.getByText(/7 transactions/i)).toBeInTheDocument()
    expect(screen.getByText('Top up eWallet')).toBeInTheDocument()
  })

  it('custom date range wins over the period chips', async () => {
    const user = userEvent.setup()
    render(withProviders(<Expenses />))
    await screen.findByText('Nasi lemak + iced tea at Mamak')

    const today = new Date()
    const fmt = (d) => d.toISOString().slice(0, 10)
    const start = new Date(today)
    start.setDate(start.getDate() - 1)
    await user.type(screen.getByLabelText('Range start date'), fmt(start))
    await user.type(screen.getByLabelText('Range end date'), fmt(today))

    const inRange = countInCurrentMonth([0, 0, 1, 1])
    expect(screen.getByText(new RegExp(`^[0-${inRange}] transactions?$`))).toBeInTheDocument()
    expect(screen.queryByText('Movie ticket')).not.toBeInTheDocument()
  })

  it('sorts by highest amount with a flat list', async () => {
    const user = userEvent.setup()
    render(withProviders(<Expenses />))
    await screen.findByText('Nasi lemak + iced tea at Mamak')

    await user.click(screen.getByRole('tab', { name: 'All Time' }))
    await user.click(screen.getByRole('button', { name: 'Sort transactions' }))
    const listbox = screen.getByRole('listbox', { name: 'Sort transactions' })
    await user.click(within(listbox).getByRole('option', { name: 'Highest amount' }))

    const flatList = screen.getByRole('list', { name: 'Transactions' })
    const rows = within(flatList).getAllByRole('listitem')
    expect(within(rows[0]).getByText('Weekly allowance')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Today' })).not.toBeInTheDocument()
  })

  it('filters by transaction type', async () => {
    const user = userEvent.setup()
    render(withProviders(<Expenses />))
    await screen.findByText('Nasi lemak + iced tea at Mamak')

    await user.click(screen.getByRole('tab', { name: 'Income' }))

    expect(screen.getByText(/1 transaction/i)).toBeInTheDocument()
    expect(screen.getByText('Weekly allowance')).toBeInTheDocument()
    expect(screen.queryByText('Nasi lemak + iced tea at Mamak')).not.toBeInTheDocument()
  })

  it('searches by title and merchant', async () => {
    const user = userEvent.setup()
    render(withProviders(<Expenses />))
    await screen.findByText('Nasi lemak + iced tea at Mamak')

    await user.type(screen.getByLabelText('Search transactions'), 'nasi lemak')
    expect(screen.getByText('Nasi lemak + iced tea at Mamak')).toBeInTheDocument()
    expect(screen.queryByText('Weekly allowance')).not.toBeInTheDocument()

    await user.clear(screen.getByLabelText('Search transactions'))
    await user.click(screen.getByRole('tab', { name: 'All Time' }))
    await user.type(screen.getByLabelText('Search transactions'), 'mid valley')
    expect(screen.getByText('Movie ticket')).toBeInTheDocument()
    expect(screen.queryByText('Weekly allowance')).not.toBeInTheDocument()
  })

  it('category dropdown opens with grouped sections without crashing', async () => {
    const user = userEvent.setup()
    render(withProviders(<Expenses />))
    await screen.findByText('Nasi lemak + iced tea at Mamak')

    await user.click(screen.getByRole('button', { name: 'Filter by category' }))
    expect(screen.getByRole('listbox', { name: 'Filter by category' })).toBeInTheDocument()
    expect(screen.getAllByText('Expense').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Income').length).toBeGreaterThan(0)
    await user.click(screen.getByRole('option', { name: 'Food & Drinks' }))
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('shows the empty state when nothing matches', async () => {
    const user = userEvent.setup()
    render(withProviders(<Expenses />))
    await screen.findByText('Nasi lemak + iced tea at Mamak')

    await user.type(screen.getByLabelText('Search transactions'), 'zzz-no-match')
    expect(screen.getByText('No transactions found')).toBeInTheDocument()
  })

  it('groups transactions under date headers with Today first', async () => {
    render(withProviders(<Expenses />))
    await screen.findByText('Nasi lemak + iced tea at Mamak')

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
    await screen.findByText('Nasi lemak + iced tea at Mamak')

    const fab = screen.getAllByRole('button', { name: 'Add Transaction' }).at(-1)
    await user.click(fab)
    const dialog = await screen.findByRole('dialog', { name: 'Add Transaction' })
    expect(within(dialog).getByLabelText('Amount (RM)')).toBeInTheDocument()
  })
})

describe('AddTransactionModal', () => {
  it('shows category and single account picker for expense type', async () => {
    render(withProviders(<AddTransactionModal open onClose={vi.fn()} />))
    await screen.findByLabelText('Account')

    expect(screen.getByRole('dialog', { name: 'Add Transaction' })).toBeInTheDocument()
    expect(screen.getByLabelText('Amount (RM)')).toBeInTheDocument()
    expect(screen.getByLabelText('Category')).toBeInTheDocument()
    expect(screen.queryByLabelText('From')).not.toBeInTheDocument()
  })

  it('switches to from/to pickers for transfer type', async () => {
    const user = userEvent.setup()
    render(withProviders(<AddTransactionModal open onClose={vi.fn()} />))
    await screen.findByLabelText('Account')

    await user.click(screen.getByRole('button', { name: 'Transfer' }))

    expect(screen.getByLabelText('From')).toBeInTheDocument()
    expect(screen.getByLabelText('To')).toBeInTheDocument()
    expect(screen.queryByLabelText('Category')).not.toBeInTheDocument()
  })

  it('validates amount and shows an error', async () => {
    const user = userEvent.setup()
    render(withProviders(<AddTransactionModal open onClose={vi.fn()} />))
    await screen.findByLabelText('Account')

    await user.click(screen.getByRole('button', { name: 'Save Transaction' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/valid amount/i)
  })

  it('rejects a transfer to the same account', async () => {
    const user = userEvent.setup()
    render(withProviders(<AddTransactionModal open onClose={vi.fn()} />))
    await screen.findByLabelText('Account')

    await user.click(screen.getByRole('button', { name: 'Transfer' }))
    await user.type(screen.getByLabelText('Amount (RM)'), '50')
    await user.type(screen.getByLabelText('Title'), 'Move money')
    await user.selectOptions(screen.getByLabelText('From'), accounts(0))
    await user.selectOptions(screen.getByLabelText('To'), accounts(0))

    await user.click(screen.getByRole('button', { name: 'Save Transaction' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/different account/i)
  })

  it('requires a title before saving', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(withProviders(<AddTransactionModal open onClose={onClose} />))
    await screen.findByLabelText('Account')

    await user.type(screen.getByLabelText('Amount (RM)'), '12.50')
    await user.selectOptions(
      screen.getByLabelText('Category'),
      screen.getByRole('option', { name: 'Food & Drinks' }).value
    )
    const accountSelect = screen.getByLabelText('Account')
    await user.selectOptions(accountSelect, within(accountSelect).getAllByRole('option')[1].value)

    await user.click(screen.getByRole('button', { name: 'Save Transaction' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/enter a title/i)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('accepts a valid expense submission and closes', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(withProviders(<AddTransactionModal open onClose={onClose} />))
    await screen.findByLabelText('Account')

    await user.type(screen.getByLabelText('Amount (RM)'), '12.50')
    await user.selectOptions(
      screen.getByLabelText('Category'),
      screen.getByRole('option', { name: 'Food & Drinks' }).value
    )
    const accountSelect = screen.getByLabelText('Account')
    const firstOption = within(accountSelect).getAllByRole('option')[1]
    await user.selectOptions(accountSelect, firstOption.value)
    await user.type(screen.getByLabelText('Title'), 'Test lunch')
    await user.type(screen.getByLabelText(/Description/), 'a birthday treat')

    await user.click(screen.getByRole('button', { name: 'Save Transaction' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the tax field for expenses with a % / RM toggle, live total, and saves the final amount', async () => {
    const user = userEvent.setup()
    render(withProviders(<AddTransactionModal open onClose={vi.fn()} />))
    await screen.findByLabelText('Account')

    // Tax row exists for expenses, empty by default
    const taxInput = screen.getByLabelText('Tax (optional)')
    expect(taxInput).toHaveValue(null)

    await user.type(screen.getByLabelText('Amount (RM)'), '100')
    await user.type(taxInput, '16')
    expect(screen.getByLabelText('Final total with tax')).toHaveTextContent(
      /RM 116\.00 final/
    )

    // Fill the rest and save
    await user.selectOptions(
      screen.getByLabelText('Category'),
      screen.getByRole('option', { name: 'Food & Drinks' }).value
    )
    const accountSelect = screen.getByLabelText('Account')
    await user.selectOptions(accountSelect, within(accountSelect).getAllByRole('option')[1].value)
    await user.type(screen.getByLabelText('Title'), 'Groceries')
    await user.click(screen.getByRole('button', { name: 'Save Transaction' }))

    // The saved form carries the tax inputs; toTransactionRow (real, from
    // the service) turns them into the final amount + tax columns.
    await waitFor(() => expect(addTransaction).toHaveBeenCalled())
    const form = addTransaction.mock.calls[0][0]
    expect(form.tax_mode).toBe('pct')
    expect(form.tax_rate_pct).toBe('16')
    expect(form.tax_amount).toBe('')
    const row = toTransactionRow(form)
    expect(row.amount).toBe('116.00')
    expect(row.tax_rate_pct).toBe(16)
    expect(row.tax_amount).toBe(16)
  })

  it('switches to RM mode, computes the total, and swaps which field is shown', async () => {
    const user = userEvent.setup()
    render(withProviders(<AddTransactionModal open onClose={vi.fn()} />))
    await screen.findByLabelText('Account')

    await user.click(screen.getByRole('button', { name: 'Tax input mode: RM' }))
    const taxInput = screen.getByLabelText('Tax (optional)')
    await user.type(screen.getByLabelText('Amount (RM)'), '100')
    await user.type(taxInput, '2.30')
    expect(screen.getByLabelText('Final total with tax')).toHaveTextContent(
      /Subtotal RM 100\.00 \+ tax RM 2\.30 = RM 102\.30 final/
    )
    // The % input is gone; only the RM input remains
    expect(screen.queryByPlaceholderText('e.g. 16 for 16% SST')).not.toBeInTheDocument()
  })

  it('hides the tax field for income and transfers', async () => {
    const user = userEvent.setup()
    render(withProviders(<AddTransactionModal open onClose={vi.fn()} />))
    await screen.findByLabelText('Account')

    expect(screen.getByLabelText('Tax (optional)')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Income' }))
    expect(screen.queryByLabelText('Tax (optional)')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Transfer' }))
    expect(screen.queryByLabelText('Tax (optional)')).not.toBeInTheDocument()
  })

  it('shows the includes-tax note on transaction rows', async () => {
    getTransactions.mockResolvedValue(
      enriched([
        {
          ...mockTransactions[0],
          tax_amount: '1.60',
        },
      ])
    )
    render(withProviders(<Expenses />))
    await screen.findByText(mockTransactions[0].description)
    expect(screen.getByText(/incl\. RM 1\.60 tax/)).toBeInTheDocument()
  })
})

function accounts(index) {
  // Helper returning the value of the nth mock account option.
  const options = ['11111111-0000-4000-8000-000000000001', '11111111-0000-4000-8000-000000000002', '11111111-0000-4000-8000-000000000003']
  return options[index]
}
