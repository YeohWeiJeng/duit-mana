import { describe, it, expect, vi } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

// --- Supabase client mock: an anonymous session by default; Friends
// tests override getSession to return a logged-in user. `from` is a
// chainable stub for AuthContext's profile fetch. ---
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

// --- socialService mock: every function returns { data, error } ---
vi.mock('../services/socialService', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    getFriends: vi.fn().mockResolvedValue({ data: [], error: null }),
    getFriendRequests: vi.fn().mockResolvedValue({ data: { incoming: [], outgoing: [] }, error: null }),
    searchUsers: vi.fn().mockResolvedValue({ data: [], error: null }),
    sendFriendRequest: vi.fn().mockResolvedValue({ data: null, error: null }),
    respondToFriendRequest: vi.fn().mockResolvedValue({ data: {}, error: null }),
    cancelFriendRequest: vi.fn().mockResolvedValue({ data: {}, error: null }),
    removeFriend: vi.fn().mockResolvedValue({ data: null, error: null }),
    getFeedPosts: vi.fn().mockResolvedValue({ data: [], error: null }),
    getRecentTransactionsForPost: vi.fn().mockResolvedValue({ data: [], error: null }),
    createPost: vi.fn().mockResolvedValue({ data: null, error: null }),
    togglePostLike: vi.fn().mockResolvedValue({ data: true, error: null }),
    getPostComments: vi.fn().mockResolvedValue({ data: [], error: null }),
    addPostComment: vi.fn().mockResolvedValue({ data: null, error: null }),
  }
})

import { supabase } from '../lib/supabaseClient'
import {
  getFriends,
  getFriendRequests,
  searchUsers,
  sendFriendRequest,
  removeFriend,
  getFeedPosts,
  getRecentTransactionsForPost,
  createPost,
  togglePostLike,
  getPostComments,
  addPostComment,
} from '../services/socialService'
import { AuthProvider } from '../contexts/AuthContext'
import { FabProvider } from '../components/common/FabContext'
import Community from '../pages/community/Community'
import Friends from '../pages/community/Friends'

const MOCK_USER = { id: '11111111-2222-3333-4444-555555555555', email: 'tester@duit.mana' }

// Feed rows shaped like getFeedPosts' display objects (Step 4). Wei Jeng
// and Jason belong to the feed; Jason has a visible amount, Amirah hides it.
let mockFeedPosts = []

async function renderFeedAsUser() {
  mockFeedPosts = [
    {
      id: 'p-1', author_id: 'u-wei-jeng', author_name: 'Wei Jeng', avatar_url: null,
      content: 'Survived the whole week on home-cooked food. Wallet says thank you!',
      transaction_id: null, hide_amount: false, amount: null,
      like_count: 12, comment_count: 3, created_at: new Date().toISOString(),
    },
    {
      id: 'p-2', author_id: 'u-jason-tan', author_name: 'Jason Tan', avatar_url: null,
      content: 'Dinner at Teoheng with the group. Simple but nice.',
      transaction_id: 't-1', hide_amount: false, amount: '28.00',
      like_count: 8, liked: true, comment_count: 2, created_at: new Date().toISOString(),
    },
    {
      id: 'p-3', author_id: 'u-amirah', author_name: 'Amirah Zulkifli', avatar_url: null,
      content: 'Finally bought the textbooks. Expensive but necessary!',
      transaction_id: 't-2', hide_amount: true, amount: null, // service never returns it
      like_count: 15, comment_count: 4, created_at: new Date().toISOString(),
    },
  ]
  getFeedPosts.mockImplementation(() =>
    Promise.resolve({ data: [...mockFeedPosts], error: null })
  )
  // The composer's real transaction picker (getRecentTransactionsForPost).
  getRecentTransactionsForPost.mockResolvedValue({
    data: [
      { id: 'tx-nasi', amount: '8.50', description: 'Nasi lemak', transaction_date: new Date().toISOString(), category_name: 'Food & Drinks', account_name: 'Cash' },
      { id: 'tx-grab', amount: '15.00', description: 'Grab ride', transaction_date: new Date().toISOString(), category_name: 'Transport', account_name: 'TNG eWallet' },
      { id: 'tx-coffee', amount: '5.50', description: 'Iced latte', transaction_date: new Date().toISOString(), category_name: 'Food & Drinks', account_name: 'Cash' },
      { id: 'tx-book', amount: '45.00', description: 'Notebook', transaction_date: new Date().toISOString(), category_name: 'Education', account_name: 'Maybank' },
      { id: 'tx-movie', amount: '20.00', description: 'Movie ticket', transaction_date: new Date().toISOString(), category_name: 'Entertainment', account_name: 'TNG eWallet' },
      { id: 'tx-old', amount: '12.00', description: 'Older movie ticket', transaction_date: new Date().toISOString(), category_name: 'Entertainment', account_name: 'Cash' },
    ],
    error: null,
  })
  createPost.mockResolvedValue({ data: null, error: null })
  togglePostLike.mockResolvedValue({ data: true, error: null })
  getPostComments.mockResolvedValue({ data: [], error: null })
  addPostComment.mockResolvedValue({ data: null, error: null })
  supabase.auth.getSession.mockResolvedValueOnce({ data: { session: { user: MOCK_USER } } })
  render(withProviders(<Community />))
  await screen.findByText(/home-cooked food/i)
}

// Fake in-memory data the mocked service functions return; tests mutate
// this then trigger the page's own refresh path.
let mockFriends = []
let mockRequests = { incoming: [], outgoing: [] }

function resetFriendsData() {
  mockFriends = [
    { friend_id: 'u-wei-jeng', full_name: 'Wei Jeng', avatar_url: null },
    { friend_id: 'u-jason-tan', full_name: 'Jason Tan', avatar_url: null },
    { friend_id: 'u-amirah', full_name: 'Amirah Zulkifli', avatar_url: null },
  ]
  mockRequests = {
    incoming: [
      { id: 'req-1', user_id: 'u-siti', from_user: 'u-siti', to_user: MOCK_USER.id, full_name: 'Siti Nurhaliza', avatar_url: null },
    ],
    outgoing: [
      { id: 'req-2', user_id: 'u-daniel', from_user: MOCK_USER.id, to_user: 'u-daniel', full_name: 'Daniel Wong', avatar_url: null },
    ],
  }
  // Live mocks: read the module-level variables on each call so tests can
  // mutate the "database" and have the page's refresh see the new state.
  getFriends.mockImplementation(() => Promise.resolve({ data: mockFriends, error: null }))
  getFriendRequests.mockImplementation(() =>
    Promise.resolve({ data: { incoming: mockRequests.incoming, outgoing: mockRequests.outgoing }, error: null })
  )
  searchUsers.mockResolvedValue({ data: [], error: null })
  sendFriendRequest.mockResolvedValue({ data: null, error: null })
}

async function renderFriendsAsUser() {
  resetFriendsData()
  supabase.auth.getSession.mockResolvedValueOnce({ data: { session: { user: MOCK_USER } } })
  render(withProviders(<Friends />))
  // The friends list renders asynchronously after the session resolves
  await screen.findByText(/my friends \(3\)/i)
}

function withProviders(ui, initialEntries = ['/']) {
  return (
    <MemoryRouter initialEntries={initialEntries}>
      <AuthProvider>
        <FabProvider>{ui}</FabProvider>
      </AuthProvider>
    </MemoryRouter>
  )
}

describe('Community feed', () => {
  it('shows the logged-out hint instead of a stuck loading state', () => {
    render(withProviders(<Community />))

    expect(screen.getByText(/please log in/i)).toBeInTheDocument()
    expect(screen.queryByText(/loading your feed/i)).not.toBeInTheDocument()
  })

  it('shows an inline error when the feed fails to load', async () => {
    supabase.auth.getSession.mockResolvedValueOnce({ data: { session: { user: MOCK_USER } } })
    getFeedPosts.mockResolvedValueOnce({
      data: null,
      error: { message: 'Network request failed' },
    })
    render(withProviders(<Community />))

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByText(/could not load your feed/i)).toBeInTheDocument()
  })

  it('renders the feed posts with authors and like counts', async () => {
    await renderFeedAsUser()

    expect(screen.getByText('Wei Jeng')).toBeInTheDocument()
    expect(screen.getByText('Jason Tan')).toBeInTheDocument()
    expect(screen.getByText('Amirah Zulkifli')).toBeInTheDocument()
    expect(screen.getByText(/home-cooked food/i)).toBeInTheDocument()
    expect(getFeedPosts).toHaveBeenCalledWith(MOCK_USER.id)
  })

  it('hides the amount on privacy-flagged posts but shows others', async () => {
    await renderFeedAsUser()

    // Jason's post shows its amount; Amirah's hides it despite having one
    expect(screen.getByText(/RM 28\.00/)).toBeInTheDocument()
    expect(screen.getAllByText(/shared this transaction privately/i).length).toBeGreaterThan(0)
  })

  it('renders the initial liked state from getFeedPosts', async () => {
    await renderFeedAsUser()

    // Jason's post is seeded as already liked by me
    const jasonPost = screen.getByLabelText('Post by Jason Tan')
    expect(within(jasonPost).getByRole('button', { name: /unlike post/i })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    // Wei Jeng's is not
    const weiJengPost = screen.getByLabelText('Post by Wei Jeng')
    expect(within(weiJengPost).getByRole('button', { name: /like post/i })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
  })

  it('liking a post calls the service and persists the toggled state', async () => {
    const user = userEvent.setup()
    await renderFeedAsUser()

    const weiJengPost = screen.getByLabelText('Post by Wei Jeng')
    const likeButton = within(weiJengPost).getByRole('button', { name: /like post/i })
    expect(likeButton).toHaveAttribute('aria-pressed', 'false')

    await user.click(likeButton)
    expect(togglePostLike).toHaveBeenCalledWith('p-1', MOCK_USER.id, false)
    // Optimistic + persisted: pressed state and count 12 → 13
    const unlikeButton = within(weiJengPost).getByRole('button', { name: /unlike post/i })
    expect(unlikeButton).toHaveAttribute('aria-pressed', 'true')
    expect(unlikeButton.textContent).toContain('13')
  })

  it('unliking a post calls the service and decrements', async () => {
    const user = userEvent.setup()
    await renderFeedAsUser()

    const jasonPost = screen.getByLabelText('Post by Jason Tan')
    const unlikeButton = within(jasonPost).getByRole('button', { name: /unlike post/i })
    expect(unlikeButton.textContent).toContain('8')

    await user.click(unlikeButton)
    expect(togglePostLike).toHaveBeenCalledWith('p-2', MOCK_USER.id, true)
    // Count 8 → 7 and the button flips to "Like post"
    const likeButton = await within(jasonPost).findByRole('button', { name: /like post/i })
    expect(likeButton.textContent).toContain('7')
  })

  it('rolls back the optimistic like and shows an error when the service fails', async () => {
    const user = userEvent.setup()
    await renderFeedAsUser()
    togglePostLike.mockResolvedValueOnce({
      data: null,
      error: { message: 'Could not save your like.' },
    })

    const weiJengPost = screen.getByLabelText('Post by Wei Jeng')
    const likeButton = within(weiJengPost).getByRole('button', { name: /like post/i })

    await user.click(likeButton)

    // Rolled back: not liked, count back to 12, error visible in the card
    await waitFor(() => {
      const rolledBack = within(weiJengPost).getByRole('button', { name: /like post/i })
      expect(rolledBack).toHaveAttribute('aria-pressed', 'false')
      expect(rolledBack.textContent).toContain('12')
    })
    expect(within(weiJengPost).getByText(/could not save your like\./i)).toBeInTheDocument()
  })

  it('expanding comments lazily fetches and renders them', async () => {
    const user = userEvent.setup()
    await renderFeedAsUser()
    getPostComments.mockResolvedValueOnce({
      data: [
        { id: 'c-1', user_id: 'u-ben', content: 'Rela bro, saya pun selalu makan situ!', author_name: 'Ben Lim', avatar_url: null, created_at: new Date().toISOString() },
        { id: 'c-2', user_id: 'u-cika', content: 'Nasi lemak 8.50 mahal sikit haha', author_name: 'Cika Iman', avatar_url: null, created_at: new Date().toISOString() },
      ],
      error: null,
    })

    const jasonPost = screen.getByLabelText('Post by Jason Tan')
    await user.click(within(jasonPost).getByRole('button', { name: /toggle comments/i }))

    expect(getPostComments).toHaveBeenCalledWith('p-2')
    expect(await within(jasonPost).findByText(/rela bro/i)).toBeInTheDocument()
    expect(within(jasonPost).getByText(/nasi lemak 8\.50 mahal/i)).toBeInTheDocument()
    expect(within(jasonPost).getByText('Ben Lim')).toBeInTheDocument()
    expect(within(jasonPost).getByLabelText('Write a comment')).toBeInTheDocument()
  })

  it('submitting a comment calls the service, appends it and bumps the count', async () => {
    const user = userEvent.setup()
    await renderFeedAsUser()
    addPostComment.mockResolvedValueOnce({
      data: {
        id: 'c-new', user_id: MOCK_USER.id, content: 'Nice!',
        author_name: 'Shou Xian', avatar_url: null, created_at: new Date().toISOString(),
      },
      error: null,
    })

    const jasonPost = screen.getByLabelText('Post by Jason Tan')
    await user.click(within(jasonPost).getByRole('button', { name: /toggle comments/i }))
    await waitFor(() => {
      expect(within(jasonPost).getByText(/no comments yet/i)).toBeInTheDocument()
    })

    await user.type(within(jasonPost).getByLabelText('Write a comment'), 'Nice!')
    await user.click(within(jasonPost).getByRole('button', { name: 'Send comment' }))

    expect(addPostComment).toHaveBeenCalledWith('p-2', MOCK_USER.id, 'Nice!')
    expect(await within(jasonPost).findByText('Nice!')).toBeInTheDocument()
    expect(within(jasonPost).getByText('Shou Xian')).toBeInTheDocument()
    expect(
      within(jasonPost).getByRole('button', { name: /toggle comments/i }).textContent
    ).toContain('3')
    expect(within(jasonPost).getByLabelText('Write a comment').value).toBe('')
  })

  it('comment errors render inline: fetch failure and submit failure keeps typed text', async () => {
    const user = userEvent.setup()
    await renderFeedAsUser()

    // (a) fetch failure
    getPostComments.mockResolvedValueOnce({
      data: null,
      error: { message: 'Could not load comments.' },
    })
    const weiJengPost = screen.getByLabelText('Post by Wei Jeng')
    await user.click(within(weiJengPost).getByRole('button', { name: /toggle comments/i }))
    expect(await within(weiJengPost).findByText(/could not load comments\./i)).toBeInTheDocument()

    // (b) submit failure — typed text is preserved
    const jasonPost = screen.getByLabelText('Post by Jason Tan')
    await user.click(within(jasonPost).getByRole('button', { name: /toggle comments/i }))
    await waitFor(() => {
      expect(within(jasonPost).getByText(/no comments yet/i)).toBeInTheDocument()
    })
    await user.type(within(jasonPost).getByLabelText('Write a comment'), 'Please survive')
    addPostComment.mockResolvedValueOnce({
      data: null,
      error: { message: 'Could not post your comment.' },
    })
    await user.click(within(jasonPost).getByRole('button', { name: 'Send comment' }))

    expect(await within(jasonPost).findByText(/could not post your comment\./i)).toBeInTheDocument()
    expect(within(jasonPost).getByLabelText('Write a comment').value).toBe('Please survive')
  })

  it('creates a post with an attached real transaction via the composer', async () => {
    const user = userEvent.setup()
    await renderFeedAsUser()

    await user.click(screen.getByRole('button', { name: /write a post/i }))
    const dialog = screen.getByRole('dialog', { name: 'New Post' })
    await user.type(within(dialog).getByLabelText("What's on your mind?"), 'My first post')

    // Recent-5 picker from getRecentTransactionsForPost, capped + hint
    const list = within(dialog).getByLabelText('Transactions to attach')
    expect(within(list).getAllByRole('button')).toHaveLength(5)
    expect(within(dialog).getByText(/showing 5 most recent/i)).toBeInTheDocument()

    await user.click(within(list).getByRole('button', { name: /Nasi lemak/ }))
    // Hide-amount toggle appears only once a transaction is attached
    expect(within(dialog).getByLabelText(/hide the amount/i)).toBeInTheDocument()
    await user.click(within(dialog).getByLabelText(/hide the amount/i))

    // The insert lands in the fake DB before the Post click resolves, so
    // the page's feed refresh sees the new row.
    mockFeedPosts.unshift({
      id: 'p-new', author_id: MOCK_USER.id, author_name: 'Shou Xian', avatar_url: null,
      content: 'My first post', transaction_id: 'tx-nasi', hide_amount: true, amount: null,
      like_count: 0, comment_count: 0, created_at: new Date().toISOString(),
    })
    await user.click(within(dialog).getByRole('button', { name: 'Post' }))

    // Real insert with the right payload, then a feed refresh
    expect(createPost).toHaveBeenCalledWith(MOCK_USER.id, {
      content: 'My first post',
      transactionId: 'tx-nasi',
      hideAmount: true,
    })
    expect(await screen.findByText('My first post')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps the composer open with an inline error when creating fails', async () => {
    const user = userEvent.setup()
    await renderFeedAsUser()
    createPost.mockResolvedValueOnce({
      data: null,
      error: { message: 'Could not publish your post.' },
    })

    await user.click(screen.getByRole('button', { name: /write a post/i }))
    const dialog = screen.getByRole('dialog', { name: 'New Post' })
    await user.type(within(dialog).getByLabelText("What's on your mind?"), 'Doomed post')
    await user.click(within(dialog).getByRole('button', { name: 'Post' }))

    expect(await within(dialog).findByText(/could not publish your post\./i)).toBeInTheDocument()
    // Nothing typed is lost; the dialog stays open
    expect(within(dialog).getByLabelText("What's on your mind?").value).toBe('Doomed post')
  })

  it('searches all transactions to attach older ones', async () => {
    const user = userEvent.setup()
    await renderFeedAsUser()

    await user.click(screen.getByRole('button', { name: /write a post/i }))
    const dialog = screen.getByRole('dialog', { name: 'New Post' })

    await user.type(
      within(dialog).getByLabelText('Search transactions to attach'),
      'movie'
    )
    const list = within(dialog).getByLabelText('Transactions to attach')
    expect(within(list).getAllByRole('button', { name: /movie ticket/i })).toHaveLength(2)
    expect(within(dialog).getByText(/2 matching transactions/i)).toBeInTheDocument()

    // Selecting the older one proves the search reaches beyond recent-5
    const older = within(list).getByRole('button', { name: /older movie ticket/i })
    await user.click(older)
    expect(older).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('Friends page', () => {
  it('shows the logged-out hint instead of a stuck loading state', () => {
    render(withProviders(<Friends />))

    expect(screen.getByText(/please log in/i)).toBeInTheDocument()
    expect(screen.queryByText(/loading your friends/i)).not.toBeInTheDocument()
  })

  it('lists friends, incoming and outgoing requests', async () => {
    await renderFriendsAsUser()

    expect(screen.getByText('Wei Jeng')).toBeInTheDocument()
    expect(screen.getByText('Siti Nurhaliza')).toBeInTheDocument() // incoming
    expect(screen.getByText('Daniel Wong')).toBeInTheDocument() // outgoing
    expect(screen.getByText(/friend requests \(1\)/i)).toBeInTheDocument()
    expect(screen.getByText(/my friends \(3\)/i)).toBeInTheDocument()
  })

  it('accepts an incoming request into the friends list', async () => {
    const user = userEvent.setup()
    await renderFriendsAsUser()

    // Accept: service updates the row, then the page refreshes both lists
    mockFriends.push({ friend_id: 'u-siti', full_name: 'Siti Nurhaliza', avatar_url: null })
    mockRequests.incoming = []
    await user.click(screen.getByRole('button', { name: /accept/i }))

    await screen.findByText(/my friends \(4\)/i)
    expect(screen.queryByText(/friend requests/i)).not.toBeInTheDocument()
    expect(getFriendRequests).toHaveBeenCalled()
  })

  it('declines an incoming request', async () => {
    const user = userEvent.setup()
    await renderFriendsAsUser()

    mockRequests.incoming = []
    await user.click(screen.getByRole('button', { name: /decline/i }))

    // Wait for the async refresh to remove the row, then assert
    await waitFor(() => {
      expect(screen.queryByText('Siti Nurhaliza')).not.toBeInTheDocument()
    })
    expect(screen.getByText(/my friends \(3\)/i)).toBeInTheDocument()
  })

  it('removes a friend via remove_friend RPC after confirming', async () => {
    const user = userEvent.setup()
    await renderFriendsAsUser()

    // First Remove click opens the confirmation dialog, nothing deleted yet
    await user.click(screen.getAllByRole('button', { name: /remove/i })[0])
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText(/will be removed from your friends list/i)).toBeInTheDocument()
    expect(screen.getByText(/my friends \(3\)/i)).toBeInTheDocument()
    expect(removeFriend).not.toHaveBeenCalled()

    // Confirm → RPC runs, then the page refreshes from the service
    mockFriends.shift() // Wei Jeng (first row) removed from the "database"
    await user.click(within(dialog).getByRole('button', { name: 'Remove Friend' }))

    expect(removeFriend).toHaveBeenCalledWith('u-wei-jeng')
    await screen.findByText(/my friends \(2\)/i)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('shows an inline error and keeps the friend when removal fails', async () => {
    const user = userEvent.setup()
    await renderFriendsAsUser()
    removeFriend.mockResolvedValueOnce({
      data: null,
      error: { message: 'Could not remove friend right now.' },
    })

    await user.click(screen.getAllByRole('button', { name: /remove/i })[0])
    const dialog = screen.getByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Remove Friend' }))

    // Error banner appears, dialog closes, friend list is untouched
    expect(await screen.findByText(/could not remove friend right now\./i)).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })
    expect(screen.getByText(/my friends \(3\)/i)).toBeInTheDocument()
    expect(screen.getByText('Wei Jeng')).toBeInTheDocument()
  })

  it('cancels an outgoing request', async () => {
    const user = userEvent.setup()
    await renderFriendsAsUser()

    await user.click(screen.getByRole('button', { name: /cancel/i }))

    await waitFor(() => {
      expect(screen.queryByText(/requests sent/i)).not.toBeInTheDocument()
    })
    expect(screen.queryByText('Daniel Wong')).not.toBeInTheDocument()
  })

  it('searches real profiles and sends a friend request', async () => {
    const user = userEvent.setup()
    await renderFriendsAsUser()
    searchUsers.mockResolvedValue({
      data: [{ id: 'u-priya', full_name: 'Priya Raman', avatar_url: null }],
      error: null,
    })

    await user.click(screen.getAllByRole('button', { name: /add friend/i })[0])
    const dialog = screen.getByRole('dialog', { name: 'Add Friend' })

    await user.type(within(dialog).getByLabelText('Search users to add'), 'priya')
    expect(await within(dialog).findByText('Priya Raman')).toBeInTheDocument()
    expect(searchUsers).toHaveBeenCalledWith('priya', MOCK_USER.id)

    await user.click(within(dialog).getByRole('button', { name: /^add$/i }))
    expect(sendFriendRequest).toHaveBeenCalledWith(MOCK_USER.id, 'u-priya')

    // The user moves out of the search results and appears as pending
    await waitFor(() => {
      expect(within(dialog).queryByText('Priya Raman')).not.toBeInTheDocument()
    })
    expect(screen.getByText(/requests sent \(2\)/i)).toBeInTheDocument()
  })
})
