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
    from: vi.fn(() => ({
      select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }),
    })),
  },
}))

// socialService mock: My Posts reads via getUserPosts; edits/deletes go
// through updatePost/deletePost. Tests mutate the fake DB and rely on
// getUserPosts re-reading it on refresh.
vi.mock('../services/socialService', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    getUserPosts: vi.fn().mockResolvedValue({ data: [], error: null }),
    getRecentTransactionsForPost: vi.fn().mockResolvedValue({ data: [], error: null }),
    updatePost: vi.fn().mockResolvedValue({ data: null, error: null }),
    deletePost: vi.fn().mockResolvedValue({ data: null, error: null }),
  }
})

import { supabase } from '../lib/supabaseClient'
import {
  getUserPosts,
  getRecentTransactionsForPost,
  updatePost,
  deletePost,
} from '../services/socialService'
import { AuthProvider } from '../contexts/AuthContext'
import Profile, { PublicProfileCard } from '../pages/profile/Profile'

const MOCK_USER = { id: '11111111-2222-3333-4444-555555555555', email: 'tester@duit.mana' }

// Fake "my posts" database; shaped like getUserPosts' display objects.
let mockMyPosts = []
let mockMyExpenses = []

function resetProfileData() {
  mockMyPosts = [
    {
      id: 'mp-1', author_id: MOCK_USER.id, author_name: 'Shou Xian', avatar_url: null,
      content: 'Meal-prepped for the whole week under RM 25. Cooking at home really is cheaper!',
      transaction_id: null, hide_amount: false, amount: null,
      like_count: 9, comment_count: 1, created_at: new Date().toISOString(),
    },
    {
      id: 'mp-2', author_id: MOCK_USER.id, author_name: 'Shou Xian', avatar_url: null,
      content: 'Weekly mamak session with the housemates.',
      transaction_id: 'tx-2', hide_amount: false, amount: '12.00',
      like_count: 5, comment_count: 2, created_at: new Date().toISOString(),
    },
    {
      id: 'mp-3', author_id: MOCK_USER.id, author_name: 'Shou Xian', avatar_url: null,
      content: "Monthly Touch 'n Go top-up — hidden amount, sad wallet.",
      transaction_id: 'tx-3', hide_amount: true, amount: null,
      like_count: 3, comment_count: 0, created_at: new Date().toISOString(),
    },
  ]
  mockMyExpenses = [
    {
      id: 'tx-1', amount: '5.50', description: 'Nasi lemak',
      transaction_date: new Date().toISOString(),
      category_name: 'Food & Drinks', account_name: 'Cash',
    },
  ]
  getUserPosts.mockImplementation(() => Promise.resolve({ data: [...mockMyPosts], error: null }))
  getRecentTransactionsForPost.mockImplementation(() =>
    Promise.resolve({ data: mockMyExpenses, error: null })
  )
  updatePost.mockResolvedValue({ data: null, error: null })
  deletePost.mockResolvedValue({ data: null, error: null })
}

async function renderProfileAsUser() {
  resetProfileData()
  supabase.auth.getSession.mockResolvedValueOnce({ data: { session: { user: MOCK_USER } } })
  render(withProviders(<Profile />))
  await screen.findByText(/my posts \(3\)/i)
}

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

  it('lists accounts with balances', () => {
    render(withProviders(<Profile />))

    const accountsSection = screen.getByLabelText(/my accounts/i)
    expect(within(accountsSection).getByText('Cash')).toBeInTheDocument()
    expect(within(accountsSection).getByText("Touch 'n Go eWallet")).toBeInTheDocument()
    expect(within(accountsSection).getByText('Maybank Savings')).toBeInTheDocument()
  })

  it('shows only my posts in My Posts with correct count', async () => {
    await renderProfileAsUser()

    const heading = screen.getByText(/my posts \(3\)/i)
    expect(heading).toBeInTheDocument()
    // Mine, not others'
    expect(screen.getByText(/meal-prepped for the whole week/i)).toBeInTheDocument()
    expect(screen.queryByText(/survived the whole week/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Wei Jeng/)).not.toBeInTheDocument()
    expect(getUserPosts).toHaveBeenCalledWith(MOCK_USER.id)
  })

  it('searches my posts by content', async () => {
    const user = userEvent.setup()
    await renderProfileAsUser()

    await user.type(screen.getByLabelText('Search my posts'), 'mamak')
    expect(screen.getByText(/weekly mamak session/i)).toBeInTheDocument()
    expect(screen.queryByText(/meal-prepped/i)).not.toBeInTheDocument()
  })

  it('filters by hidden amounts', async () => {
    const user = userEvent.setup()
    await renderProfileAsUser()

    await user.click(screen.getByRole('tab', { name: 'Hidden amounts' }))
    expect(screen.getByText(/monthly touch 'n go top-up/i)).toBeInTheDocument()
    expect(screen.queryByText(/meal-prepped/i)).not.toBeInTheDocument()
  })

  it('edits a post through the shared composer with prefill', async () => {
    const user = userEvent.setup()
    await renderProfileAsUser()

    await user.click(screen.getAllByLabelText('Edit post')[0])
    const dialog = screen.getByRole('dialog', { name: 'Edit Post' })
    // Prefilled with the post's content
    const textarea = within(dialog).getByLabelText(/what's on your mind/i)
    expect(textarea.value.length).toBeGreaterThan(10)
    // Save button reads Save Changes
    expect(within(dialog).getByRole('button', { name: 'Save Changes' })).toBeInTheDocument()

    await user.clear(textarea)
    await user.type(textarea, 'Edited post content')
    // Update succeeds → the fake DB changes → refresh shows the edit
    mockMyPosts[0] = { ...mockMyPosts[0], content: 'Edited post content' }
    await user.click(within(dialog).getByRole('button', { name: 'Save Changes' }))

    expect(updatePost).toHaveBeenCalledWith('mp-1', MOCK_USER.id, expect.objectContaining({
      content: 'Edited post content',
    }))
    expect(await screen.findByText('Edited post content')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('deletes a post only after confirmation', async () => {
    const user = userEvent.setup()
    await renderProfileAsUser()

    await user.click(screen.getAllByLabelText('Delete post')[0])
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText(/removed permanently/i)).toBeInTheDocument()

    // Confirm → real delete → refresh drops the row
    mockMyPosts.shift()
    await user.click(within(dialog).getByRole('button', { name: 'Delete Post' }))

    expect(deletePost).toHaveBeenCalledWith('mp-1', MOCK_USER.id)
    await screen.findByText(/my posts \(2\)/i)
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
