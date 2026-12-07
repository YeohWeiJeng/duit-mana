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
    from: vi.fn((table) => ({
      select: () => ({
        eq: () => ({
          single: () =>
            Promise.resolve({
              data: table === 'profiles' ? mockProfileRow : null,
              error: null,
            }),
        }),
      }),
    })),
  },
}))

// The "profiles" row AuthContext loads for the logged-in user; tests
// mutate preferences directly or via the updatePreferences mock.
let mockProfileRow = { preferences: {} }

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

// Preferences persist via profileService.updatePreferences + the AuthContext
// refresh; mock the service so tests control what "the database" stores.
const { updatePreferences } = vi.hoisted(() => ({ updatePreferences: vi.fn() }))
vi.mock('../services/profileService', async (importOriginal) => ({
  ...(await importOriginal()),
  updatePreferences,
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
    setPostPhotos: vi.fn().mockResolvedValue({ data: null, error: null }),
    uploadPostImage: vi.fn().mockResolvedValue({ data: null, error: null }),
    deletePostImage: vi.fn().mockResolvedValue({ data: null, error: null }),
    extractStoragePathFromUrl: vi.fn(() => null),
    deletePost: vi.fn().mockResolvedValue({ data: null, error: null }),
    // Signed-URL resolution for post-images storage paths (My Posts gallery)
    getPostPhotoUrl: vi.fn(async (path) =>
      path?.startsWith('post-images/') ? `https://signed.example/${path}` : null
    ),
  }
})

import { supabase } from '../lib/supabaseClient'
import {
  getUserPosts,
  getRecentTransactionsForPost,
  updatePost,
  setPostPhotos,
  deletePost,
  uploadPostImage,
  deletePostImage,
} from '../services/socialService'
import { beforeEach } from 'vitest'
beforeEach(() => {
  getAccounts.mockResolvedValue(accountsData)
  getTransactions.mockResolvedValue(mockTransactions)
  mockProfileRow = { id: MOCK_USER.id, full_name: 'Shou Xian', preferences: {} }
  updatePreferences.mockImplementation(async (_userId, patch) => {
    mockProfileRow = { ...mockProfileRow, preferences: { ...mockProfileRow.preferences, ...patch } }
    return mockProfileRow.preferences
  })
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
      photos: [{ storage_path: 'post-images/u1/old.jpg' }],
      like_count: 9, comment_count: 1, created_at: new Date().toISOString(),
    },
    {
      id: 'mp-2', author_id: MOCK_USER.id, author_name: 'Shou Xian', avatar_url: null,
      content: 'Weekly mamak session with the housemates.',
      transaction_id: 'tx-2', hide_amount: false, amount: '12.00',
      transaction_title: 'Mamak supper', transaction_category: 'Food & Drinks',
      transaction_merchant: 'Restoran Murni',
      like_count: 5, comment_count: 2, created_at: new Date().toISOString(),
    },
    {
      id: 'mp-3', author_id: MOCK_USER.id, author_name: 'Shou Xian', avatar_url: null,
      content: "Monthly Touch 'n Go top-up — hidden amount, sad wallet.",
      transaction_id: 'tx-3', hide_amount: true, amount: null,
      transaction_title: "Touch 'n Go top-up", transaction_category: 'Transport',
      transaction_merchant: null,
      photos: ['post-images/u1/topup-1.jpg', 'post-images/u1/topup-2.jpg'],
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
    const dialog = await screen.findByRole('dialog', { name: 'Edit Post' })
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

  it('editing a post can add photos and remove existing ones through the edit modal', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:profile-1')
    URL.revokeObjectURL = vi.fn()
    const user = userEvent.setup()
    await renderProfileAsUser()

    await user.click(screen.getAllByLabelText('Edit post')[0])
    const dialog = await screen.findByRole('dialog', { name: 'Edit Post' })

    // Current gallery thumbnail + multi-photo controls are present
    expect(within(dialog).getByRole('img', { name: /current photo 1/i })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Add from Gallery' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Take Photo' })).toBeInTheDocument()

    // Mark the existing photo for removal and add a new one
    await user.click(within(dialog).getByRole('button', { name: 'Remove photo 1' }))
    expect(await within(dialog).findByText(/1 photo will be removed when you save changes/i)).toBeInTheDocument()
    const file = new File(['new-bytes'], 'new.jpg', { type: 'image/jpeg' })
    await user.upload(within(dialog).getByLabelText('Choose photo from gallery'), [file])
    expect(await within(dialog).findByRole('img', { name: /new photo 1/i })).toBeInTheDocument()

    // Save → confirm → upload + updatePost + setPostPhotos with the new gallery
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
    // Gallery: old removed, new appended (bucket-prefixed)
    expect(setPostPhotos).toHaveBeenCalledWith('mp-1', MOCK_USER.id, [
      'post-images/u1/new.jpg',
    ])
    expect(updatePost).toHaveBeenCalledWith('mp-1', MOCK_USER.id, expect.objectContaining({
      imageUrl: 'https://example.supabase.co/storage/v1/object/public/post-images/u1/new.jpg',
    }))
    // The removed photo's file is deleted from Storage
    expect(deletePostImage).toHaveBeenCalledWith('u1/old.jpg')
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
    const textarea = within(screen.getByRole('dialog', { name: 'Edit Post' })).getByLabelText(
      /what's on your mind/i
    )
    await user.clear(textarea)
    await user.type(textarea, 'Doomed edit')

    await user.click(screen.getByRole('button', { name: 'Save Changes' }))
    const confirm = screen.getByRole('alertdialog')
    await user.click(within(confirm).getByRole('button', { name: 'Save Changes' }))

    // Confirm closed; the edit modal re-opens with content intact + error banner
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })
    const retryDialog = screen.getByRole('dialog', { name: 'Edit Post' })
    expect(retryDialog).toBeInTheDocument()
    expect(within(retryDialog).getByLabelText(/what's on your mind/i).value).toBe('Doomed edit')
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

  it('expands a post to show its transaction card and hides RM 0.00', async () => {
    const user = userEvent.setup()
    await renderProfileAsUser()

    // Collapsed: attached transaction shows a category·amount pill, and a
    // post with no amount NEVER renders RM 0.00 anywhere.
    expect(screen.getByText(/food & drinks/i)).toBeInTheDocument()
    expect(screen.getByText('RM 12.00')).toBeInTheDocument()
    expect(screen.queryByText('RM 0.00')).not.toBeInTheDocument()
    expect(screen.queryByText(/text only/i)).not.toBeInTheDocument()

    // Expand mp-2 (mamak post): full transaction card with merchant
    const mamakRow = screen.getByText(/weekly mamak session/i).closest('li')
    await user.click(within(mamakRow).getByLabelText(/toggle post from/i))
    const card = screen.getByText('Mamak supper').closest('div.rounded-2xl')
    expect(within(card).getByText('Food & Drinks')).toBeInTheDocument()
    expect(within(card).getByText('RM 12.00')).toBeInTheDocument()
    expect(within(card).getByText('Restoran Murni')).toBeInTheDocument()
    expect(screen.getByText(/open in community/i)).toBeInTheDocument()
  })

  it('expands a hidden-amount post with a multi-photo gallery', async () => {
    const user = userEvent.setup()
    await renderProfileAsUser()

    // Collapsed: hidden pill + thumbnail (signed URL resolves async) with +N badge
    const hiddenPill = screen.getByText(/amount hidden/i)
    expect(hiddenPill).toBeInTheDocument()
    const row = hiddenPill.closest('li')
    expect(await within(row).findByAltText(/photo from post from/i)).toBeInTheDocument()
    expect(within(row).getByText('+1')).toBeInTheDocument()

    // Expand: both photos resolve from post-images storage paths
    await user.click(within(row).getByLabelText(/toggle post from/i))
    const gallery = within(row).getByLabelText(/photos from post from/i)
    const images = within(gallery).getAllByRole('img')
    expect(images).toHaveLength(2)
    expect(images[0]).toHaveAttribute('src', 'https://signed.example/post-images/u1/topup-1.jpg')
    expect(images[1]).toHaveAttribute('src', 'https://signed.example/post-images/u1/topup-2.jpg')
    // Transaction card keeps the layout but swaps the amount for the lock pill
    expect(within(row).getAllByText(/hidden/i).length).toBeGreaterThan(0)
    expect(within(row).getByText("Touch 'n Go top-up")).toBeInTheDocument()
    expect(within(row).queryByText('RM 0.00')).not.toBeInTheDocument()
    expect(within(row).getByText(/open in community/i)).toBeInTheDocument()
  })

  it('shows a View Feed link in the My Posts header', async () => {
    await renderProfileAsUser()
    expect(screen.getByText(/my posts \(3\)/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /view feed/i })).toHaveAttribute(
      'href',
      '/community'
    )
  })

  it('saves the discreet mode preference to Supabase with auto-save', async () => {
    const user = userEvent.setup()
    // Keep a live session so the post-save refreshProfile() re-reads the
    // mocked profiles row (which the updatePreferences mock mutates).
    supabase.auth.getSession.mockResolvedValue({
      data: { session: { user: MOCK_USER } },
    })
    await renderProfileAsUser()

    const toggle = screen.getByLabelText(/Discreet Mode \/ Hide Balances/)
    expect(toggle.checked).toBe(false)
    await user.click(toggle)

    await waitFor(() => {
      expect(updatePreferences).toHaveBeenCalledWith(
        MOCK_USER.id,
        expect.objectContaining({ discreet_mode: true })
      )
    })
    // Inline auto-save status confirms the write
    expect(await screen.findByText(/preferences saved/i)).toBeInTheDocument()
    // Preferences flip live: balances become masked + reveal toggle appears
    expect(await screen.findByText(/balances hidden/i)).toBeInTheDocument()
  })

  it('persists other preferences (period, budget, notifications)', async () => {
    const user = userEvent.setup()
    supabase.auth.getSession.mockResolvedValue({
      data: { session: { user: MOCK_USER } },
    })
    await renderProfileAsUser()

    await user.selectOptions(screen.getByLabelText('Default Expenses Period'), 'this-month')
    await waitFor(() => {
      expect(updatePreferences).toHaveBeenCalledWith(
        MOCK_USER.id,
        expect.objectContaining({ default_expenses_period: 'this-month' })
      )
    })

    const budget = screen.getByLabelText('Monthly Budget Target (RM)')
    await user.type(budget, '500')
    budget.blur()
    await waitFor(() => {
      expect(updatePreferences).toHaveBeenCalledWith(
        MOCK_USER.id,
        expect.objectContaining({ monthly_budget: 500 })
      )
    })

    await user.click(screen.getByLabelText(/Social notifications/))
    await waitFor(() => {
      expect(updatePreferences).toHaveBeenCalledWith(
        MOCK_USER.id,
        expect.objectContaining({ notify_social: false })
      )
    })
  })

  it('exports transactions as a CSV download', async () => {
    const user = userEvent.setup()
    supabase.auth.getSession.mockResolvedValue({
      data: { session: { user: MOCK_USER } },
    })
    const realCreateObjectURL = URL.createObjectURL
    const realRevokeObjectURL = URL.revokeObjectURL
    const realClick = HTMLAnchorElement.prototype.click
    URL.createObjectURL = vi.fn(() => 'blob:csv')
    URL.revokeObjectURL = vi.fn()
    const clickSpy = vi.fn()
    HTMLAnchorElement.prototype.click = clickSpy

    try {
      await renderProfileAsUser()
      await user.click(screen.getByRole('button', { name: /export csv/i }))

      await waitFor(() => expect(clickSpy).toHaveBeenCalled())
      expect(getTransactions).toHaveBeenCalled()
      expect(await screen.findByText(/exported \d+ transactions?/i)).toBeInTheDocument()
    } finally {
      URL.createObjectURL = realCreateObjectURL
      URL.revokeObjectURL = realRevokeObjectURL
      HTMLAnchorElement.prototype.click = realClick
    }
  })

  it('masks balances in Discreet Mode and reveals them with the eye toggle', async () => {
    const user = userEvent.setup()
    mockProfileRow = { id: MOCK_USER.id, full_name: 'Shou Xian', preferences: { discreet_mode: true } }
    supabase.auth.getSession.mockResolvedValueOnce({
      data: { session: { user: MOCK_USER } },
    })
    render(withProviders(<Profile />))
    await screen.findByText(/my posts \(3\)/i)

    // Balance tiles masked, in both stats and the accounts list
    expect(screen.getAllByText('RM ••••').length).toBeGreaterThanOrEqual(2)
    // Balance math still ran underneath (masked display only)
    expect(screen.getByText(/balances hidden/i)).toBeInTheDocument()

    // Quick reveal toggle unmasks
    await user.click(screen.getByLabelText('Reveal balances'))
    expect(screen.queryByText('RM ••••')).not.toBeInTheDocument()
    expect(screen.getByText(/balances visible/i)).toBeInTheDocument()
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
