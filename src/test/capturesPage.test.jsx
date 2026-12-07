import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
      signOut: vi.fn(),
    },
  },
}))

// captureService mocked with fixtures; the modal's services are also
// mocked so the confirm dialog can load its pickers.
const PENDING = [
  {
    id: 'cap-1',
    status: 'pending',
    direction: 'expense',
    amount: '5.35',
    counterparty: 'CHAN DELIGHT RECIPE',
    note: null,
    dedup_key: 'tng|DuitNow Payment|53|1796674196342|companion-app',
    captured_at: new Date(Date.now() - 5 * 60000).toISOString(),
  },
  {
    id: 'cap-2',
    status: 'pending',
    direction: 'income',
    amount: '0.01',
    counterparty: 'YEOH WEI JENG',
    note: '圣诞礼物',
    dedup_key: 'tng|Ka-ching! Incoming Money.|40|1796674136000|companion-app',
    captured_at: new Date(Date.now() - 60 * 60000).toISOString(),
  },
]
const DECISIONS = [
  {
    id: 'cap-0',
    status: 'confirmed',
    direction: 'expense',
    amount: '1.00',
    counterparty: 'TAN SHOU SHENG',
    decided_at: new Date(Date.now() - 3 * 3600000).toISOString(),
  },
]

vi.mock('../services/captureService', () => ({
  getPendingCaptures: vi.fn(async () => PENDING),
  getPendingCaptureCount: vi.fn(async () => PENDING.length),
  getRecentDecisions: vi.fn(async () => DECISIONS),
  confirmCapture: vi.fn(async () => 'tx-new-id'),
  rejectCapture: vi.fn(async () => undefined),
}))

// The modal loads pickers from accountService/expenseService (the
// REAL modules the component imports — mocking dashboardService here
// once left the selects empty). The page ALSO reads accounts for the
// TNG prefill — a TNG account is included for that path.
vi.mock('../services/accountService', () => ({
  getAccounts: vi.fn(async () => [
    { id: 'a1', name: 'Cash', account_type: 'cash' },
    { id: 'a-tng', name: 'TNG eWallet', account_type: 'ewallet' },
  ]),
}))
vi.mock('../services/expenseService', () => ({
  getCategories: vi.fn(async () => [
    { id: 1, name: 'Food & Drinks', transaction_type: 'expense' },
  ]),
  validateTransaction: vi.fn(() => null),
  // main's tax feature — the modal imports this
  resolveTax: vi.fn(async () => null),
}))

vi.mock('../hooks/useAuth', () => ({
  useAuth: vi.fn(() => ({ profile: null })),
}))

import { AuthProvider } from '../contexts/AuthContext'
import Captures from '../pages/captures/Captures'
import { confirmCapture, rejectCapture } from '../services/captureService'

function withProviders(ui) {
  return <MemoryRouter><AuthProvider>{ui}</AuthProvider></MemoryRouter>
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('Captures page', () => {
  it('lists pending captures with direction badges and notes', async () => {
    render(withProviders(<Captures />))

    expect(await screen.findByText('CHAN DELIGHT RECIPE')).toBeInTheDocument()
    expect(screen.getByText('YEOH WEI JENG')).toBeInTheDocument()
    // The note renders inside a composed line — match by content
    expect(
      screen.getAllByText((_, el) => el?.textContent?.includes('圣诞礼物') === true).length
    ).toBeGreaterThan(0)
    // Expense pink amount + income teal amount
    expect(screen.getByText('−RM 5.35')).toBeInTheDocument()
    expect(screen.getByText('+RM 0.01')).toBeInTheDocument()
    // Income candidate hint
    expect(screen.getByText(/Candidate income/i)).toBeInTheDocument()
    // Pending badge shows the count
    expect(screen.getByText('2 pending')).toBeInTheDocument()
  })

  it('shows the empty state when nothing is pending', async () => {
    const { getPendingCaptures, getRecentDecisions } = await import(
      '../services/captureService'
    )
    getPendingCaptures.mockResolvedValueOnce([])
    getRecentDecisions.mockResolvedValueOnce([])

    render(withProviders(<Captures />))

    expect(await screen.findByText('Nothing to review')).toBeInTheDocument()
    expect(screen.getByText(/companion app/i)).toBeInTheDocument()
  })

  it('rejecting a capture asks for confirmation, then calls the RPC', async () => {
    const user = userEvent.setup()
    render(withProviders(<Captures />))

    const rejectButtons = await screen.findAllByRole('button', { name: /reject/i })
    await user.click(rejectButtons[0])

    // ConfirmDialog appears
    expect(
      screen.getByText('Reject this capture?')
    ).toBeInTheDocument()
    // Card Reject buttons + the dialog's confirm button share the label;
    // the dialog's is the last one rendered inside the dialog
    const rejectConfirm = screen
      .getAllByRole('button', { name: 'Reject' })
      .find((b) => b.closest('[role=dialog], [role=alertdialog]'))
    await user.click(rejectConfirm)

    await screen.findByText('CHAN DELIGHT RECIPE')
    expect(rejectCapture).toHaveBeenCalledWith('cap-1')
  })

  it('confirm opens the prefilled transaction modal and saves via the confirm RPC', async () => {
    const user = userEvent.setup()
    render(withProviders(<Captures />))

    const confirmButtons = await screen.findAllByRole('button', { name: /confirm/i })
    await user.click(confirmButtons[0])

    // The standard modal, prefilled from the capture
    const dialog = await screen.findByRole('dialog', { name: 'Add Transaction' })
    expect(screen.getByLabelText('Amount (RM)')).toHaveValue(5.35)
    // Title carries the capture-kind verb; merchant keeps the raw name
    expect(
      within(dialog).getByDisplayValue('Pay to CHAN DELIGHT RECIPE')
    ).toBeInTheDocument()
    expect(
      within(dialog).getAllByDisplayValue(/CHAN DELIGHT RECIPE/i).length
    ).toBeGreaterThanOrEqual(2)

    // Account is AUTO-prefilled with the TNG eWallet (auto-capture is
    // TNG-only). The modal loads pickers async — wait for them, then
    // verify the selection (the user can still change it).
    const accountSelect = screen.getByLabelText('Account')
    await waitFor(() =>
      expect(
        within(accountSelect).getAllByRole('option').length
      ).toBeGreaterThan(2)
    )
    expect(accountSelect).toHaveValue('a-tng')
    // Category is the remaining confirm-time choice; options carry ids
    // as values
    await user.selectOptions(
      screen.getByLabelText('Category'),
      '1'
    )

    await user.click(screen.getByRole('button', { name: /save transaction/i }))

    // The confirm RPC ran (not addTransaction — the page owns the save)
    await screen.findByText('CHAN DELIGHT RECIPE')
    expect(confirmCapture).toHaveBeenCalledTimes(1)
    const [captureId, form] = confirmCapture.mock.calls[0]
    expect(captureId).toBe('cap-1')
    expect(form.transaction_type).toBe('expense')
    expect(Number(form.amount)).toBe(5.35)
    // TNG account was prefilled (and left unchanged by the user)
    expect(form.account_id).toBe('a-tng')
    // Unset pickers arrive as null — never '' (Postgres uuid cast)
    expect(form.to_account_id).toBeNull()
  })
})
