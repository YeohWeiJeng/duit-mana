import { describe, it, expect, vi } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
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
    uploadPostImage: vi.fn().mockResolvedValue({ data: null, error: null }),
    deletePostImage: vi.fn().mockResolvedValue({ data: null, error: null }),
    extractStoragePathFromUrl: vi.fn(() => null),
    deletePost: vi.fn().mockResolvedValue({ data: null, error: null }),
  }
})

import { supabase } from '../lib/supabaseClient'
import {
  getUserPosts,
  getRecentTransactionsForPost,
  updatePost,
  deletePost,
  uploadPostImage,
} from '../services/socialService'
import { beforeEach } from 'vitest'
beforeEach(() => {
  getAccounts.mockResolvedValue(accountsData)
  getTransactions.mockResolvedValue(mockTransactions)
})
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
      image_url: 'https://example.supabase.co/storage/v1/object/public/post-images/u1/old.jpg',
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
    for (const label of ['Total Balance', 'Transactions', 'Friends', 'Posts']) {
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

  it('edits a post: confirm dialog → loading → toast + refreshed list', async () => {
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

    // TC-PR-03: Save → confirmation dialog opens (green positive theme)
    await user.click(within(dialog).getByRole('button', { name: 'Save Changes' }))
    const confirm = screen.getByRole('alertdialog')
    expect(within(confirm).getByText(/save changes to this post\?/i)).toBeInTheDocument()
    expect(confirm.querySelector('span.rounded-full').className).toContain('income')
    expect(
      within(confirm).getByRole('button', { name: 'Save Changes' }).className
    ).toContain('income')
    expect(updatePost).not.toHaveBeenCalled()

    // The fake DB changes before confirming, so the refresh sees the edit
    mockMyPosts[0] = { ...mockMyPosts[0], content: 'Edited post content' }
    await user.click(within(confirm).getByRole('button', { name: 'Save Changes' }))

    expect(updatePost).toHaveBeenCalledWith('mp-1', MOCK_USER.id, expect.objectContaining({
      content: 'Edited post content',
    }))
    expect(await screen.findByText('Edited post content')).toBeInTheDocument()
    // Success toast; both dialogs closed
    expect(await screen.findByText(/post updated/i)).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })
    expect(screen.queryByRole('dialog', { name: 'Edit Post' })).not.toBeInTheDocument()
  })

  it('editing a post can replace its photo through the edit modal', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:profile-1')
    URL.revokeObjectURL = vi.fn()
    const user = userEvent.setup()
    await renderProfileAsUser()

    await user.click(screen.getAllByLabelText('Edit post')[0])
    const dialog = screen.getByRole('dialog', { name: 'Edit Post' })

    // Current photo preview + controls are present
    expect(within(dialog).getByRole('img', { name: /current or pending photo/i })).toHaveAttribute(
      'src',
      'https://example.supabase.co/storage/v1/object/public/post-images/u1/old.jpg'
    )
    expect(within(dialog).getByRole('button', { name: 'Choose from Gallery' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Retake Photo' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Remove Photo' })).toBeInTheDocument()

    // Pick a new photo → preview swaps + hint updates
    const file = new File(['new-bytes'], 'new.jpg', { type: 'image/jpeg' })
    await user.upload(within(dialog).getByLabelText('Choose photo from gallery'), file)
    expect(await within(dialog).findByText(/new photo selected — save changes to apply\./i)).toBeInTheDocument()
    expect(within(dialog).getByRole('img', { name: /current or pending photo/i })).toHaveAttribute(
      'src',
      'blob:profile-1'
    )

    // Save → confirm → upload + updatePost with the new imageUrl
    uploadPostImage.mockResolvedValueOnce({
      data: {
        publicUrl: 'https://example.supabase.co/storage/v1/object/public/post-images/u1/new.jpg',
        path: 'u1/new.jpg',
      },
      error: null,
    })
    await user.click(within(dialog).getByRole('button', { name: 'Save Changes' }))
    const confirm = screen.getByRole('alertdialog')
    await user.click(within(confirm).getByRole('button', { name: 'Save Changes' }))

    expect(uploadPostImage).toHaveBeenCalled()
    expect(updatePost).toHaveBeenCalledWith('mp-1', MOCK_USER.id, expect.objectContaining({
      imageUrl: 'https://example.supabase.co/storage/v1/object/public/post-images/u1/new.jpg',
    }))
    expect(await screen.findByText(/post updated/i)).toBeInTheDocument()
  })

  it('edit failure closes the confirm dialog but keeps the edit form for retry', async () => {
    const user = userEvent.setup()
    await renderProfileAsUser()
    updatePost.mockResolvedValueOnce({
      data: null,
      error: { message: 'Could not save your changes.' },
    })

    await user.click(screen.getAllByLabelText('Edit post')[0])
    const dialog = screen.getByRole('dialog', { name: 'Edit Post' })
    const textarea = within(dialog).getByLabelText(/what's on your mind/i)
    await user.clear(textarea)
    await user.type(textarea, 'Doomed edit')

    await user.click(within(dialog).getByRole('button', { name: 'Save Changes' }))
    const confirm = screen.getByRole('alertdialog')
    await user.click(within(confirm).getByRole('button', { name: 'Save Changes' }))

    // Confirm closed; edit modal open with content intact + error banner
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })
    expect(screen.getByRole('dialog', { name: 'Edit Post' })).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/what's on your mind/i).value).toBe('Doomed edit')
    expect(await screen.findByText(/could not save your changes\./i)).toBeInTheDocument()
  })

  it('deletes a post only after confirmation, with a toast', async () => {
    const user = userEvent.setup()
    await renderProfileAsUser()

    await user.click(screen.getAllByLabelText('Delete post')[0])
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText(/removed permanently/i)).toBeInTheDocument()
    // Destructive theme: red icon chip and red confirm button
    expect(dialog.querySelector('span.rounded-full').className).toContain('expense')
    expect(within(dialog).getByRole('button', { name: 'Delete Post' }).className).toContain('expense')

    // Confirm → real delete → refresh drops the row (loading covers both)
    mockMyPosts.shift()
    await user.click(within(dialog).getByRole('button', { name: 'Delete Post' }))

    expect(deletePost).toHaveBeenCalledWith('mp-1', MOCK_USER.id)
    await screen.findByText(/my posts \(2\)/i)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    // Success toast
    expect(await screen.findByText(/post deleted/i)).toBeInTheDocument()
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
