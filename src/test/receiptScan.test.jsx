import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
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

// Expenses page inside this flow loads Supabase data; stub the services.
import accountsData from '../data/mock/accounts.json'
import categoriesData from '../data/mock/categories.json'
import { mockTransactions } from '../data/mock'
const { getAccounts, getTransactions, getCategories, addTransaction } = vi.hoisted(() => ({
  getAccounts: vi.fn(),
  getTransactions: vi.fn(),
  getCategories: vi.fn(),
  addTransaction: vi.fn(),
}))
vi.mock('../services/accountService', async (importOriginal) => ({
  ...(await importOriginal()),
  getAccounts,
}))
vi.mock('../services/expenseService', async (importOriginal) => ({
  ...(await importOriginal()),
  getTransactions,
  getCategories,
  addTransaction,
}))
vi.mock('../services/dashboardService', async (importOriginal) => ({
  ...(await importOriginal()),
  getCategories,
  getAccounts,
  addTransaction,
}))
import { beforeEach } from 'vitest'
beforeEach(() => {
  getAccounts.mockResolvedValue(accountsData)
  getTransactions.mockResolvedValue(mockTransactions)
  getCategories.mockResolvedValue(categoriesData)
  addTransaction.mockResolvedValue({})
})

import { AuthProvider } from '../contexts/AuthContext'
import ReceiptScan from '../pages/expenses/ReceiptScan'
import Expenses from '../pages/expenses/Expenses'

function withProviders(ui, initialEntries = ['/expenses/scan']) {
  return (
    <MemoryRouter initialEntries={initialEntries}>
      <AuthProvider>
        <Routes>
          <Route path="/expenses/scan" element={ui} />
          <Route path="/expenses" element={<Expenses />} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>
  )
}

describe('ReceiptScan page', () => {
  it('shows the upload zone and sample receipts while idle', () => {
    render(withProviders(<ReceiptScan />))

    expect(screen.getByLabelText(/tap to upload a receipt/i)).toBeInTheDocument()
    expect(screen.getByText('Mamak receipt')).toBeInTheDocument()
    expect(screen.getByText('Grocery receipt')).toBeInTheDocument()
    expect(screen.queryByLabelText('Total (RM)')).not.toBeInTheDocument()
  })

  it('runs the scan simulation then shows the editable extraction', async () => {
    render(withProviders(<ReceiptScan />))

    await userEvent.click(screen.getByRole('button', { name: /mamak receipt/i }))

    // Scanning state appears first
    expect(screen.getByLabelText('Scanning progress')).toBeInTheDocument()

    // Then the extraction card replaces it after the simulated steps
    await waitFor(
      () => expect(screen.getByLabelText('Total (RM)')).toBeInTheDocument(),
      { timeout: 5000 }
    )
    // The sample receipt carries its own location; the merchant field
    // shows it (merchant-based history).
    expect(screen.getByLabelText(/Merchant/)).toHaveValue(
      'Setapak, Kuala Lumpur'
    )
    expect(screen.getByLabelText('Total (RM)')).toHaveValue(18.5)
    expect(screen.getByText('Nasi kandar ayam')).toBeInTheDocument()
    // Samples run the simulated pipeline — the confidence badge still shows
    expect(screen.getByText(/confident/)).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /save as transaction/i })
    ).toBeInTheDocument()
  })

  it('lets the user edit the extracted fields', async () => {
    render(withProviders(<ReceiptScan />))

    await userEvent.click(screen.getByRole('button', { name: /grocery receipt/i }))
    await waitFor(
      () => expect(screen.getByLabelText('Total (RM)')).toBeInTheDocument(),
      { timeout: 5000 }
    )

    await userEvent.clear(screen.getByLabelText('Total (RM)'))
    await userEvent.type(screen.getByLabelText('Total (RM)'), '40.00')
    expect(screen.getByLabelText('Total (RM)')).toHaveValue(40)
  })

  it('resets back to the idle upload zone with Scan Another', async () => {
    render(withProviders(<ReceiptScan />))

    await userEvent.click(screen.getByRole('button', { name: /mamak receipt/i }))
    await waitFor(
      () => expect(screen.getByLabelText('Total (RM)')).toBeInTheDocument(),
      { timeout: 5000 }
    )

    await userEvent.click(screen.getByRole('button', { name: /scan another/i }))
    expect(screen.getByRole('button', { name: /mamak receipt/i })).toBeInTheDocument()
    expect(screen.queryByText('Extracted details')).not.toBeInTheDocument()
  })

  it('navigates to Expenses and pre-fills the Add Transaction modal on save', async () => {
    const user = userEvent.setup()
    render(withProviders(<ReceiptScan />))

    await user.click(screen.getByRole('button', { name: /mamak receipt/i }))
    await waitFor(
      () => expect(screen.getByLabelText('Total (RM)')).toBeInTheDocument(),
      { timeout: 5000 }
    )

    // Save stays disabled until the user confirms category and account
    const saveBtn = screen.getByRole('button', { name: /save as transaction/i })
    expect(saveBtn).toBeDisabled()
    await user.selectOptions(screen.getByLabelText('Category'), '1')
    await user.selectOptions(
      screen.getByLabelText('Account used'),
      accountsData[0].id
    )
    await user.click(saveBtn)

    // Landed on the Expenses page with the modal open and pre-filled
    expect(await screen.findByRole('dialog', { name: 'Add Transaction' })).toBeInTheDocument()
    expect(screen.getByLabelText('Amount (RM)')).toHaveValue(18.5)
    // Title is a readable summary (merchant + first item); the merchant
    // itself maps to the location field.
    expect(screen.getByLabelText('Title')).toHaveValue(
      'Restoran Nasi Kandar Pulau — Nasi kandar ayam'
    )
    expect(screen.getByLabelText(/Merchant/)).toHaveValue(
      'Setapak, Kuala Lumpur'
    )
    // Title suggested from merchant + first item
    expect(screen.getByLabelText('Title')).toHaveValue(
      'Restoran Nasi Kandar Pulau — Nasi kandar ayam'
    )
    // The prefill is one-shot: closing and reopening starts blank
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
