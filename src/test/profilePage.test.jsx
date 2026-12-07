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

// Profile's accounts section is Supabase-backed; feed it the mock dataset.
import accountsData from '../data/mock/accounts.json'
import { mockTransactions } from '../data/mock'
const { getAccounts, getTransactions } = vi.hoisted(() => ({
  getAccounts: vi.fn(),
  getTransactions: vi.fn(),
}))
vi.mock('../services/accountService', async (importOriginal) => ({
  ...(await importOriginal()),
  getAccounts,
}))
vi.mock('../services/expenseService', async (importOriginal) => ({
  ...(await importOriginal()),
  getTransactions,
}))
import { beforeEach } from 'vitest'
beforeEach(() => {
  getAccounts.mockResolvedValue(accountsData)
  getTransactions.mockResolvedValue(mockTransactions)
})

import { AuthProvider } from '../contexts/AuthContext'
import Profile, { PublicProfileCard } from '../pages/profile/Profile'

function withProviders(ui) {
  return (
    <MemoryRouter>
      <AuthProvider>{ui}</AuthProvider>
    </MemoryRouter>
  )
}

describe('Profile page', () => {
  it('renders header with name, member since and stats tiles', () => {
    render(withProviders(<Profile />))

    // Name appears in the header hero and elsewhere (posts/navbar) —
    // check the header section specifically
    const header = screen.getByLabelText('Profile header')
    expect(within(header).getByText('Shou Xian')).toBeInTheDocument()
    expect(within(header).getByText(/member since november 2026/i)).toBeInTheDocument()
    expect(within(header).getByText('Edit Profile')).toBeInTheDocument()

    const stats = screen.getByLabelText('Your stats')
    for (const label of ['Total Balance', 'Transactions', 'Friends', 'Groups', 'Posts']) {
      expect(within(stats).getByText(label)).toBeInTheDocument()
    }
  })

  it('lists accounts with balances', async () => {
    render(withProviders(<Profile />))

    const accountsSection = screen.getByLabelText(/my accounts/i)
    expect(
      await within(accountsSection).findByText('Cash')
    ).toBeInTheDocument()
    expect(within(accountsSection).getByText("Touch 'n Go eWallet")).toBeInTheDocument()
    expect(within(accountsSection).getByText('Maybank Savings')).toBeInTheDocument()
  })

  it('shows only my posts in My Posts with correct count', () => {
    render(withProviders(<Profile />))

    const heading = screen.getByText(/my posts \(\d+\)/i)
    expect(heading).toBeInTheDocument()
    // Mine, not others'
    expect(screen.getByText(/meal-prepped for the whole week/i)).toBeInTheDocument()
    expect(screen.queryByText(/survived the whole week/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Wei Jeng/)).not.toBeInTheDocument()
  })

  it('searches my posts by content', async () => {
    const user = userEvent.setup()
    render(withProviders(<Profile />))

    await user.type(screen.getByLabelText('Search my posts'), 'mamak')
    expect(screen.getByText(/weekly mamak session/i)).toBeInTheDocument()
    expect(screen.queryByText(/meal-prepped/i)).not.toBeInTheDocument()
  })

  it('filters by hidden amounts', async () => {
    const user = userEvent.setup()
    render(withProviders(<Profile />))

    await user.click(screen.getByRole('tab', { name: 'Hidden amounts' }))
    expect(screen.getByText(/monthly touch 'n go top-up/i)).toBeInTheDocument()
    expect(screen.queryByText(/meal-prepped/i)).not.toBeInTheDocument()
  })

  it('edits a post through the shared composer with prefill', async () => {
    const user = userEvent.setup()
    render(withProviders(<Profile />))

    await user.click(screen.getAllByLabelText('Edit post')[0])
    const dialog = screen.getByRole('dialog', { name: 'Edit Post' })
    // Prefilled with the post's content
    const textarea = within(dialog).getByLabelText(/what's on your mind/i)
    expect(textarea.value.length).toBeGreaterThan(10)
    // Save button reads Save Changes
    expect(within(dialog).getByRole('button', { name: 'Save Changes' })).toBeInTheDocument()

    await user.clear(textarea)
    await user.type(textarea, 'Edited post content')
    await user.click(within(dialog).getByRole('button', { name: 'Save Changes' }))

    expect(screen.getByText('Edited post content')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('deletes a post only after confirmation', async () => {
    const user = userEvent.setup()
    render(withProviders(<Profile />))

    const before = screen.getByText(/my posts \(\d+\)/i).textContent.match(/\d+/)[0]
    await user.click(screen.getAllByLabelText('Delete post')[0])
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText(/removed permanently/i)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Delete Post' }))
    const after = screen.getByText(/my posts \(\d+\)/i).textContent.match(/\d+/)[0]
    expect(Number(after)).toBe(Number(before) - 1)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('flips preference toggles (demo only)', async () => {
    const user = userEvent.setup()
    render(withProviders(<Profile />))

    const toggles = screen.getAllByRole('checkbox')
    const first = toggles[0]
    const wasChecked = first.checked
    await user.click(first)
    expect(first.checked).toBe(!wasChecked)
  })
})

describe('PublicProfileCard', () => {
  it('renders read-only profile with add friend action', () => {
    render(withProviders(<PublicProfileCard name="Wei Jeng" memberSince="November 2026" />))

    expect(screen.getByText('Wei Jeng')).toBeInTheDocument()
    expect(screen.getByText(/member since november 2026/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /add friend/i })).toBeInTheDocument()
    // No edit affordance on a public card
    expect(screen.queryByLabelText('Edit post')).not.toBeInTheDocument()
  })
})
