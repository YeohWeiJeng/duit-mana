import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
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
import { FabProvider } from '../components/common/FabContext'
import ReceiptScan from '../pages/expenses/ReceiptScan'
import Expenses from '../pages/expenses/Expenses'
import { extractReceipt } from '../services/receiptOcr'

vi.mock('../services/receiptOcr', async (importOriginal) => ({
  ...(await importOriginal()),
  extractReceipt: vi.fn(),
}))

vi.mock('../hooks/useAuth', () => {
  const useAuth = vi.fn(() => ({ profile: null }))
  return { useAuth }
})

/** Point the useAuth mock at a given profile for one test. */
async function mockProfile(profile) {
  const { useAuth } = await import('../hooks/useAuth')
  useAuth.mockImplementation(() => ({ profile }))
}

// Camera capture: stub getUserMedia with a fake stream and video element.
// jsdom's video elements have no real dimensions, so capturePhoto is
// driven through a stubbed drawImage/toBlob pipeline via the canvas mock.
function stubCamera() {
  const track = { stop: vi.fn() }
  const stream = { getTracks: () => [track] }
  const play = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(window.HTMLMediaElement.prototype, 'play', {
    configurable: true,
    value: play,
  })
  const getUserMedia = vi.fn().mockResolvedValue(stream)
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  })
  return { stream, track, getUserMedia }
}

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

  it('opens the camera, captures a photo, and runs OCR on the snapped file', { timeout: 10000 }, async () => {
    const user = userEvent.setup()
    const camera = stubCamera()
    // jsdom video elements never get videoWidth, so capture would bail
    // out; stub canvas to return a JPEG blob as if a frame was drawn.
    Object.defineProperty(window.HTMLVideoElement.prototype, 'videoWidth', {
      configurable: true,
      value: 1280,
    })
    Object.defineProperty(window.HTMLVideoElement.prototype, 'videoHeight', {
      configurable: true,
      value: 720,
    })
    const captured = vi.fn()
    // jsdom canvases have no 2d context; stub draw + encode
    window.HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      drawImage: vi.fn(),
    }))
    window.HTMLCanvasElement.prototype.toBlob = function (cb, type) {
      captured(type)
      cb(new Blob(['jpeg'], { type }))
    }

    render(withProviders(<ReceiptScan />))
    expect(screen.queryByRole('dialog', { name: 'Camera capture' })).not.toBeInTheDocument()

    extractReceipt.mockResolvedValueOnce({
      merchant: 'Restoran Nasi Kandar Pulau',
      total: 18.5,
      date: '2026-03-01T12:00',
      items: [{ name: 'Nasi kandar ayam', price: 18.5 }],
      confidence: 82,
    })

    await user.click(screen.getByRole('button', { name: /snap with camera/i }))
    const dialog = screen.getByRole('dialog', { name: 'Camera capture' })
    expect(within(dialog).getByLabelText('Camera preview')).toBeInTheDocument()
    expect(camera.getUserMedia).toHaveBeenCalledWith(
      expect.objectContaining({ video: expect.objectContaining({ facingMode: 'environment' }) })
    )

    await user.click(within(dialog).getByRole('button', { name: /capture receipt photo/i }))

    // The snapped frame became a JPEG and fed straight into real OCR
    expect(captured).toHaveBeenCalledWith('image/jpeg')
    expect(extractReceipt).toHaveBeenCalledTimes(1)
    const [file] = extractReceipt.mock.calls[0]
    expect(file).toBeInstanceOf(File)
    expect(file.name).toMatch(/^receipt-.*\.jpg$/)
    expect(file.type).toBe('image/jpeg')
    // Camera overlay closed and the scanning phase is visible
    expect(screen.queryByRole('dialog', { name: 'Camera capture' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Scanning progress')).toBeInTheDocument()

    // Extracted details land in the editable form like an upload does
    await waitFor(
      () => expect(screen.getByLabelText('Total (RM)')).toBeInTheDocument(),
      { timeout: 5000 }
    )
    // Stream stopped when the overlay closed
    expect(camera.track.stop).toHaveBeenCalled()
  })

  it('shows a friendly message and keeps upload available when the camera is denied', async () => {
    const user = userEvent.setup()
    const getUserMedia = vi.fn().mockRejectedValue(
      Object.assign(new Error('denied'), { name: 'NotAllowedError' })
    )
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    })

    render(withProviders(<ReceiptScan />))
    await user.click(screen.getByRole('button', { name: /snap with camera/i }))

    const dialog = screen.getByRole('dialog', { name: 'Camera capture' })
    expect(
      within(dialog).getByText(/camera permission was denied/i)
    ).toBeInTheDocument()
    // Capture disabled; user can fall back to the upload flow
    expect(
      within(dialog).getByRole('button', { name: /capture receipt photo/i })
    ).toBeDisabled()
    await user.click(within(dialog).getByRole('button', { name: /close and upload instead/i }))
    expect(screen.queryByRole('dialog', { name: 'Camera capture' })).not.toBeInTheDocument()
    expect(screen.getByLabelText(/tap to upload a receipt/i)).toBeInTheDocument()
  })

  it('closes the camera overlay without capturing', async () => {
    const user = userEvent.setup()
    const camera = stubCamera()

    render(withProviders(<ReceiptScan />))
    await user.click(screen.getByRole('button', { name: /snap with camera/i }))
    await user.click(screen.getByRole('button', { name: 'Close camera' }))

    expect(screen.queryByRole('dialog', { name: 'Camera capture' })).not.toBeInTheDocument()
    expect(camera.track.stop).toHaveBeenCalled()
    expect(extractReceipt).not.toHaveBeenCalled()
  })

  it('shows Try Again and Enter Manually recovery buttons when OCR fails', async () => {
    const user = userEvent.setup()
    extractReceipt.mockRejectedValueOnce(new Error('Tesseract exploded'))

    render(withProviders(<ReceiptScan />))
    const input = document.getElementById('receipt-upload')
    await user.upload(input, new File(['receipt-bytes'], 'bad-receipt.jpg', { type: 'image/jpeg' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Tesseract exploded')
    const tryAgain = within(alert).getByRole('button', { name: /try again/i })
    expect(
      within(alert).getByRole('button', { name: /enter manually/i })
    ).toBeInTheDocument()

    // "Try Again" returns to the idle capture screen
    await user.click(tryAgain)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByLabelText(/tap to upload a receipt/i)).toBeInTheDocument()
  })

  it('edits an item name continuously without losing input focus', async () => {
    const user = userEvent.setup()
    render(withProviders(<ReceiptScan />))

    await user.click(screen.getByRole('button', { name: /mamak receipt/i }))
    await waitFor(
      () => expect(screen.getByLabelText('Total (RM)')).toBeInTheDocument(),
      { timeout: 5000 }
    )

    await user.click(screen.getByRole('button', { name: 'Edit item 1' }))
    const itemNameInput = screen.getByLabelText('Item 1 name')
    await user.clear(itemNameInput)
    await user.type(itemNameInput, 'Roti Canai')
    expect(itemNameInput).toHaveValue('Roti Canai')
    expect(itemNameInput).toHaveFocus()
  })

  it('registers the mobile + FAB button to open AddTransactionModal', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/expenses/scan']}>
        <AuthProvider>
          <FabProvider>
            <ReceiptScan />
          </FabProvider>
        </AuthProvider>
      </MemoryRouter>
    )

    const fab = await screen.findByRole('button', { name: 'Add Transaction' })
    await user.click(fab)
    expect(await screen.findByRole('dialog', { name: 'Add Transaction' })).toBeInTheDocument()
  })

  it('navigates to Expenses without opening the modal on Enter Manually', async () => {
    const user = userEvent.setup()
    extractReceipt.mockRejectedValueOnce(new Error('scan failed'))

    render(withProviders(<ReceiptScan />))
    await user.upload(
      document.getElementById('receipt-upload'),
      new File(['receipt-bytes'], 'bad-receipt.jpg', { type: 'image/jpeg' })
    )
    const alert = await screen.findByRole('alert')
    await user.click(within(alert).getByRole('button', { name: /enter manually/i }))

    // Landed on Expenses with no prefill modal open
    expect(screen.queryByRole('dialog', { name: 'Add Transaction' })).not.toBeInTheDocument()
  })

  it('pre-selects the preferred default account on extraction', async () => {
    const defaultId = accountsData[0].id
    await mockProfile({ preferences: { default_account_id: defaultId } })

    render(withProviders(<ReceiptScan />))

    await userEvent.click(screen.getByRole('button', { name: /mamak receipt/i }))
    await waitFor(
      () => expect(screen.getByLabelText('Total (RM)')).toBeInTheDocument(),
      { timeout: 5000 }
    )

    // The simulated extraction starts from the user's preferred wallet
    expect(screen.getByLabelText('Account used')).toHaveValue(defaultId)
    // Save stays blocked only by the still-empty category
    expect(screen.getByRole('button', { name: /save as transaction/i })).toBeDisabled()
  })
})
