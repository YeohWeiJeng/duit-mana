import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signOut: vi.fn(),
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u' } } }),
    },
    from: vi.fn(() => {
      const builder = {}
      const promise = Promise.resolve({ data: [], error: null })
      for (const m of ['select', 'eq', 'order', 'insert', 'update', 'delete']) builder[m] = vi.fn(() => builder)
      builder.then = promise.then.bind(promise)
      return builder
    }),
  },
}))

import accountsData from '../data/mock/accounts.json'
import categoriesData from '../data/mock/categories.json'
import { mockTransactions } from '../data/mock'
const { getAccounts, getTransactions, getCategories, addTransaction } = vi.hoisted(() => ({
  getAccounts: vi.fn(),
  getTransactions: vi.fn(),
  getCategories: vi.fn(),
  addTransaction: vi.fn(),
}))
vi.mock('../services/accountService', async (o) => ({ ...(await o()), getAccounts }))
vi.mock('../services/expenseService', async (o) => ({ ...(await o()), getTransactions, getCategories, addTransaction }))
vi.mock('../services/receiptStorage', () => ({ uploadReceipt: vi.fn() }))

beforeEach(() => {
  getAccounts.mockResolvedValue(accountsData)
  getTransactions.mockResolvedValue(mockTransactions)
  getCategories.mockResolvedValue(categoriesData)
  addTransaction.mockResolvedValue({})
})

import { AuthProvider } from '../contexts/AuthContext'
import { FabProvider } from '../components/common/FabContext'
import Expenses from '../pages/expenses/Expenses'
import { MobileTabBar } from '../components/common/Sidebar'

describe('items via Expenses page', () => {
  it('item rows accept typing (name, price, multiple rows) from the page flow', async () => {
    const user = userEvent.setup()
    function SameTree() {
      return (
        <MemoryRouter initialEntries={['/expenses']}>
          <AuthProvider>
            <FabProvider>
              <Expenses />
              <MobileTabBar />
            </FabProvider>
          </AuthProvider>
        </MemoryRouter>
      )
    }
    render(<SameTree />)
    await screen.findByText('Nasi lemak + iced tea at Mamak')

    await user.click(screen.getAllByRole('button', { name: 'Add Transaction' }).at(-1))
    const dialog = await screen.findByRole('dialog', { name: 'Add Transaction' })
    await user.click(within(dialog).getByRole('button', { name: /add item/i }))
    const name = within(dialog).getByLabelText('Item 1 name')
    const price = within(dialog).getByLabelText('Item 1 price (RM)')
    await user.type(price, '5.5')
    await user.type(name, 'Roti')
    expect(name).toHaveValue('Roti')
    expect(price).toHaveValue(5.5)
    // second row keeps independent state
    await user.click(within(dialog).getByRole('button', { name: /add item/i }))
    await user.type(within(dialog).getByLabelText('Item 2 name'), 'Teh ais')
    expect(within(dialog).getByLabelText('Item 2 name')).toHaveValue('Teh ais')
  })
})

import { within } from '@testing-library/react'
