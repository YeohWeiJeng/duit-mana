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
    from: vi.fn(() => {
      // Fully chainable builder: any method order works, terminal await
      // resolves with empty data.
      const builder = {}
      for (const m of ['select', 'eq', 'order', 'limit', 'single', 'insert', 'update', 'delete']) {
        builder[m] = vi.fn(() => builder)
      }
      builder.then = (resolve) =>
        Promise.resolve({ data: [], error: null }).then(resolve)
      return builder
    }),
    storage: {
      from: vi.fn(() => ({
        upload: vi.fn().mockResolvedValue({ data: {}, error: null }),
        getPublicUrl: vi.fn(() => ({ data: { publicUrl: '' } })),
        remove: vi.fn().mockResolvedValue({ data: [], error: null }),
        createSignedUrl: vi.fn(async (path) => ({
          data: { signedUrl: path ? `https://signed.example/${path}` : null },
          error: null,
        })),
        createSignedUrls: vi.fn(async (paths = []) => ({
          data: paths.map((path) => ({
            path,
            signedUrl: `https://signed.example/${path}`,
          })),
          error: null,
        })),
      })),
    },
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
    updatePost: vi.fn().mockResolvedValue({ data: null, error: null }),
    setPostPhotos: vi.fn().mockResolvedValue({ data: null, error: null }),
    uploadPostImage: vi.fn().mockResolvedValue({ data: null, error: null }),
    deletePostImage: vi.fn().mockResolvedValue({ data: null, error: null }),
    getPostPhotoUrl: vi.fn(async (path) =>
      path?.startsWith('post-images/') ? `https://signed.example/${path}` : null
    ),
    warmPostPhotoUrls: vi.fn().mockResolvedValue(new Map()),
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
  respondToFriendRequest,
  cancelFriendRequest,
  removeFriend,
  getFeedPosts,
  getRecentTransactionsForPost,
  createPost,
  updatePost,
  setPostPhotos,
  uploadPostImage,
  deletePostImage,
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
      transaction_title: 'Dinner at Teoheng',
      transaction_category: 'Food & Drinks',
      transaction_merchant: 'Restaurant Teoheng',
      like_count: 8, liked: true, comment_count: 2, created_at: new Date().toISOString(),
    },
    {
      id: 'p-3', author_id: 'u-amirah', author_name: 'Amirah Zulkifli', avatar_url: null,
      content: 'Finally bought the textbooks. Expensive but necessary!',
      transaction_id: 't-2', hide_amount: true, amount: null, // service never returns it
      transaction_title: 'Textbooks for the semester',
      transaction_category: 'Education',
      transaction_merchant: null,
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
  updatePost.mockResolvedValue({ data: null, error: null })
  uploadPostImage.mockResolvedValue({ data: null, error: null })
  deletePostImage.mockResolvedValue({ data: null, error: null })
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
let mockRequests = { incoming: [], outgoing: [], declined: [] }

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
    declined: [
      { id: 'req-3', user_id: 'u-priya', from_user: MOCK_USER.id, to_user: 'u-priya', status: 'declined', full_name: 'Priya Raman', avatar_url: null },
    ],
  }
  // Live mocks: read the module-level variables on each call so tests can
  // mutate the "database" and have the page's refresh see the new state.
  getFriends.mockImplementation(() => Promise.resolve({ data: mockFriends, error: null }))
  getFriendRequests.mockImplementation(() =>
    Promise.resolve({
      data: {
        incoming: mockRequests.incoming,
        outgoing: mockRequests.outgoing,
        declined: mockRequests.declined,
      },
      error: null,
    })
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
    // Hidden posts render the card with a lock pill and title, never an amount
    expect(screen.getAllByText('Hidden').length).toBeGreaterThan(0)
    expect(screen.getByText('Textbooks for the semester')).toBeInTheDocument()
    expect(screen.queryByText(/RM 20\.00/)).not.toBeInTheDocument()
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
    // Top toast confirms the comment
    expect(await screen.findByText(/comment added/i)).toBeInTheDocument()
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

    // The insert lands in the fake DB before confirming, so the feed
    // refresh after createPost sees the new row.
    mockFeedPosts.unshift({
      id: 'p-new', author_id: MOCK_USER.id, author_name: 'Shou Xian', avatar_url: null,
      content: 'My first post', transaction_id: 'tx-nasi', hide_amount: true, amount: null,
      like_count: 0, comment_count: 0, created_at: new Date().toISOString(),
    })

    // TC-FD-05: Post → confirmation dialog opens first (green positive
    // theme), nothing sent yet
    await user.click(within(dialog).getByRole('button', { name: 'Post' }))
    const confirm = screen.getByRole('alertdialog')
    expect(within(confirm).getByText(/publish this post\?/i)).toBeInTheDocument()
    expect(confirm.querySelector('span.rounded-full').className).toContain('income')
    expect(within(confirm).getByRole('button', { name: 'Post' }).className).toContain('income')
    expect(createPost).not.toHaveBeenCalled()
    await user.click(within(confirm).getByRole('button', { name: 'Post' }))

    // Real insert with the right payload, then a feed refresh
    expect(createPost).toHaveBeenCalledWith(MOCK_USER.id, {
      content: 'My first post',
      transactionId: 'tx-nasi',
      hideAmount: true,
      imageUrl: null,
      photoPaths: expect.any(Array),
      snapshot: {
        title: 'Nasi lemak',
        category: 'Food & Drinks',
        merchant: null,
        amount: '8.50',
      },
    })
    expect(await screen.findByText('My first post')).toBeInTheDocument()
    // Success toast + both dialogs close
    expect(await screen.findByText(/post shared successfully/i)).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })
    expect(screen.queryByRole('dialog', { name: 'New Post' })).not.toBeInTheDocument()
  })

  it('photo previews render and Remove clears them', async () => {
    // jsdom URL.createObjectURL is unimplemented — stub it
    URL.createObjectURL = vi.fn(() => 'blob:preview-1')
    URL.revokeObjectURL = vi.fn()
    const user = userEvent.setup()
    await renderFeedAsUser()

    await user.click(screen.getByRole('button', { name: /write a post/i }))
    const dialog = screen.getByRole('dialog', { name: 'New Post' })
    await user.type(within(dialog).getByLabelText("What's on your mind?"), 'Photo post')

    // Select TWO photos via the hidden gallery input (multi-select)
    const file = new File(['fake-image-bytes'], 'sunset.jpg', { type: 'image/jpeg' })
    const file2 = new File(['other-bytes'], 'other.png', { type: 'image/png' })
    await user.upload(within(dialog).getByLabelText('Choose photo from gallery'), [file, file2])

    // Both previews show with per-photo Remove buttons AND the add
    // controls stay visible beside them
    const previews = await within(dialog).findAllByRole('img', { name: /photo \d+ to attach/i })
    expect(previews).toHaveLength(2)
    expect(within(dialog).getByRole('button', { name: 'Remove photo 1' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Remove photo 2' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Add from Gallery' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Take Another Photo' })).toBeInTheDocument()

    // Removing the first photo clears it and renumbers the rest
    await user.click(within(dialog).getByRole('button', { name: 'Remove photo 1' }))
    expect(within(dialog).getByRole('img', { name: /photo 1 to attach/i })).toHaveAttribute('src', 'blob:preview-1')
    expect(within(dialog).queryByRole('img', { name: /photo 2 to attach/i })).not.toBeInTheDocument()

    // Removing the last photo brings the plain buttons back
    await user.click(within(dialog).getByRole('button', { name: 'Remove photo 1' }))
    expect(within(dialog).queryByRole('img', { name: /photo \d+ to attach/i })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Gallery' })).toBeInTheDocument()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview-1')
  })

  it('publishing with a photo uploads it and passes image_url to createPost', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:preview-2')
    URL.revokeObjectURL = vi.fn()
    const user = userEvent.setup()
    await renderFeedAsUser()
    uploadPostImage.mockResolvedValueOnce({
      data: { publicUrl: 'https://example.supabase.co/post-images/me/photo.jpg', path: 'me/photo.jpg' },
      error: null,
    })

    await user.click(screen.getByRole('button', { name: /write a post/i }))
    const dialog = screen.getByRole('dialog', { name: 'New Post' })
    await user.type(within(dialog).getByLabelText("What's on your mind?"), 'My photo post')

    const file = new File(['fake-image-bytes'], 'sunset.jpg', { type: 'image/jpeg' })
    await user.upload(within(dialog).getByLabelText('Choose photo from gallery'), [file])
    await within(dialog).findByRole('img', { name: /photo 1 to attach/i })

    // Confirm publish (Post → confirm dialog → Post)
    await user.click(within(dialog).getByRole('button', { name: 'Post' }))
    const confirm = screen.getByRole('alertdialog')
    await user.click(within(confirm).getByRole('button', { name: 'Post' }))

    expect(uploadPostImage).toHaveBeenCalled()
    expect(createPost).toHaveBeenCalledWith(MOCK_USER.id, expect.objectContaining({
      content: 'My photo post',
      imageUrl: 'https://example.supabase.co/post-images/me/photo.jpg',
    }))
  })

  it('FULL pipeline: photo post publishes, feed refreshes from server, PostCard renders it', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:full-1')
    URL.revokeObjectURL = vi.fn()
    const user = userEvent.setup()
    await renderFeedAsUser()

    // The server will return the new post (with its photo) after publish
    uploadPostImage.mockResolvedValueOnce({
      data: {
        publicUrl: 'https://example.supabase.co/storage/v1/object/public/post-images/u1/live.jpg',
        path: 'u1/live.jpg',
      },
      error: null,
    })

    await user.click(screen.getByRole('button', { name: /write a post/i }))
    const dialog = screen.getByRole('dialog', { name: 'New Post' })
    await user.type(within(dialog).getByLabelText("What's on your mind?"), 'Live photo post')

    const file = new File(['live-bytes'], 'live.jpg', { type: 'image/jpeg' })
    await user.upload(within(dialog).getByLabelText('Choose photo from gallery'), [file])
    await within(dialog).findByRole('img', { name: /photo 1 to attach/i })

    // The "server DB" gets the new post before the refresh that publish
    // triggers — mirroring how insert lands before getFeedPosts re-runs.
    mockFeedPosts.unshift({
      id: 'p-live', author_id: MOCK_USER.id, author_name: 'Shou Xian', avatar_url: null,
      content: 'Live photo post', transaction_id: null, hide_amount: false, amount: null,
      image_url: 'https://example.supabase.co/storage/v1/object/public/post-images/u1/live.jpg',
      like_count: 0, comment_count: 0, created_at: new Date().toISOString(),
    })

    // Confirm publish: Post → green confirm → Post
    await user.click(within(dialog).getByRole('button', { name: 'Post' }))
    const confirm = screen.getByRole('alertdialog')
    await user.click(within(confirm).getByRole('button', { name: 'Post' }))

    // The contract: upload ran with the File, createPost received the
    // EXACT publicUrl from the upload result
    expect(uploadPostImage).toHaveBeenCalledWith(MOCK_USER.id, file)
    expect(createPost).toHaveBeenCalledWith(MOCK_USER.id, expect.objectContaining({
      content: 'Live photo post',
      imageUrl: 'https://example.supabase.co/storage/v1/object/public/post-images/u1/live.jpg',
    }))

    // getFeedPosts re-ran (server-truth refresh after publish) and the
    // feed now renders the new post WITH its photo via PostCard
    const post = await screen.findByLabelText('Post by Shou Xian')
    expect(await within(post).findByText(/live photo post/i)).toBeInTheDocument()
    const img = await within(post).findByRole('img', { name: /photo attached by shou xian/i })
    expect(img).toHaveAttribute('src', 'https://example.supabase.co/storage/v1/object/public/post-images/u1/live.jpg')
    // Success toast and closed modals
    expect(await screen.findByText(/post shared successfully/i)).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('upload failure aborts createPost — no photoless post, error shown, draft kept', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:fail-1')
    URL.revokeObjectURL = vi.fn()
    const user = userEvent.setup()
    await renderFeedAsUser()
    uploadPostImage.mockResolvedValueOnce({
      data: null,
      error: { message: 'Photo upload failed — please try again.' },
    })

    await user.click(screen.getByRole('button', { name: /write a post/i }))
    const dialog = screen.getByRole('dialog', { name: 'New Post' })
    await user.type(within(dialog).getByLabelText("What's on your mind?"), 'Doomed photo post')

    const file = new File(['doomed-bytes'], 'doomed.jpg', { type: 'image/jpeg' })
    await user.upload(within(dialog).getByLabelText('Choose photo from gallery'), [file])
    await within(dialog).findByRole('img', { name: /photo 1 to attach/i })

    // Confirm publish — the upload fails
    await user.click(within(dialog).getByRole('button', { name: 'Post' }))
    const confirm = screen.getByRole('alertdialog')
    await user.click(within(confirm).getByRole('button', { name: 'Post' }))

    // createPost must NEVER run — the post is not silently published
    // without its photo
    expect(createPost).not.toHaveBeenCalled()

    // The exact upload error is visible in the composer, which stays
    // open with the caption and photo intact for retry
    expect(await within(dialog).findByText(/photo upload failed — please try again\./i)).toBeInTheDocument()
    expect(within(dialog).getByLabelText("What's on your mind?").value).toBe('Doomed photo post')
    expect(within(dialog).getByRole('img', { name: /photo 1 to attach/i })).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })
    // No toast (nothing was published), no feed refresh call for publish
    expect(screen.queryByText(/post shared successfully/i)).not.toBeInTheDocument()
  })

  it('PostCard renders the attached photo when image_url is present', async () => {
    // Render with a seed post that carries a photo
    mockFeedPosts = [
      {
        id: 'p-photo', author_id: 'u-wei-jeng', author_name: 'Wei Jeng', avatar_url: null,
        content: 'Sunset at the mamak', transaction_id: null, hide_amount: false, amount: null,
        image_url: 'https://example.supabase.co/post-images/u1/pic.jpg',
        like_count: 1, comment_count: 0, created_at: new Date().toISOString(),
      },
    ]
    getFeedPosts.mockImplementation(() => Promise.resolve({ data: [...mockFeedPosts], error: null }))
    getRecentTransactionsForPost.mockResolvedValue({ data: [], error: null })
    supabase.auth.getSession.mockResolvedValueOnce({ data: { session: { user: MOCK_USER } } })
    render(withProviders(<Community />))
    await screen.findByText(/sunset at the mamak/i)

    const post = screen.getByLabelText('Post by Wei Jeng')
    const img = within(post).getByRole('img', { name: /photo attached by wei jeng/i })
    expect(img).toHaveAttribute('src', 'https://example.supabase.co/post-images/u1/pic.jpg')
    expect(img).toHaveAttribute('loading', 'lazy')

    // A friend's post has NO edit-photo affordance
    expect(within(post).queryByRole('button', { name: 'Edit photo' })).not.toBeInTheDocument()
  })

  it("author's own post can add photos: upload + updatePost + setPostPhotos + toast", async () => {
    URL.createObjectURL = vi.fn(() => 'blob:edit-1')
    URL.revokeObjectURL = vi.fn()
    const user = userEvent.setup()
    // One own post with a photo + one friend post (must NOT get the button)
    mockFeedPosts = [
      {
        id: 'p-own', author_id: MOCK_USER.id, author_name: 'Shou Xian', avatar_url: null,
        content: 'My photo post', transaction_id: null, hide_amount: false, amount: null,
        image_url: 'https://example.supabase.co/storage/v1/object/public/post-images/u1/old.jpg',
        photos: [{ storage_path: 'post-images/u1/old.jpg' }],
        like_count: 0, comment_count: 0, created_at: new Date().toISOString(),
      },
      {
        id: 'p-friend', author_id: 'u-wei-jeng', author_name: 'Wei Jeng', avatar_url: null,
        content: 'Friend post', transaction_id: null, hide_amount: false, amount: null,
        like_count: 1, comment_count: 0, created_at: new Date().toISOString(),
      },
    ]
    getFeedPosts.mockImplementation(() => Promise.resolve({ data: [...mockFeedPosts], error: null }))
    getRecentTransactionsForPost.mockResolvedValue({ data: [], error: null })
    supabase.auth.getSession.mockResolvedValueOnce({ data: { session: { user: MOCK_USER } } })
    render(withProviders(<Community />))
    await screen.findByText(/my photo post/i)

    // Own post shows the Edit Photos button; friend post does not
    const ownPost = screen.getByLabelText('Post by Shou Xian')
    const friendPost = screen.getByLabelText('Post by Wei Jeng')
    expect(within(ownPost).getByRole('button', { name: 'Edit photo' })).toBeInTheDocument()
    expect(within(friendPost).queryByRole('button', { name: 'Edit photo' })).not.toBeInTheDocument()

    // Open the edit-photos modal, add a new photo, Save → green confirm
    await user.click(within(ownPost).getByRole('button', { name: 'Edit photo' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit Photos' })
    const file = new File(['new-bytes'], 'new.jpg', { type: 'image/jpeg' })
    await user.upload(within(dialog).getByLabelText('Choose photo from gallery'), [file])
    expect(await within(dialog).findByRole('img', { name: /new photo 1/i })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))

    const confirm = screen.getByRole('alertdialog')
    expect(updatePost).not.toHaveBeenCalled()

    uploadPostImage.mockResolvedValueOnce({
      data: {
        publicUrl: 'https://example.supabase.co/storage/v1/object/public/post-images/u1/new.jpg',
        path: 'u1/new.jpg',
      },
      error: null,
    })
    // The DB reflects the change before the refresh
    mockFeedPosts[0] = {
      ...mockFeedPosts[0],
      image_url: 'https://example.supabase.co/storage/v1/object/public/post-images/u1/new.jpg',
    }
    await user.click(within(confirm).getByRole('button', { name: 'Save Photo' }))

    expect(uploadPostImage).toHaveBeenCalled()
    // Existing photo kept + new one appended (bucket-prefixed for signing)
    expect(setPostPhotos).toHaveBeenCalledWith('p-own', MOCK_USER.id, [
      'post-images/u1/old.jpg',
      'post-images/u1/new.jpg',
    ])
    // Primary image unchanged (first gallery slot untouched)
    expect(updatePost).toHaveBeenCalledWith(
      'p-own',
      MOCK_USER.id,
      expect.objectContaining({
        imageUrl: 'https://example.supabase.co/storage/v1/object/public/post-images/u1/old.jpg',
      })
    )
    // Nothing was removed, so no storage deletes happened
    expect(deletePostImage).not.toHaveBeenCalled()
    expect(await screen.findByText(/post photos updated/i)).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })
  })

  it("author's own post can remove its photo: red confirm + toast", async () => {
    const user = userEvent.setup()
    mockFeedPosts = [
      {
        id: 'p-own2', author_id: MOCK_USER.id, author_name: 'Shou Xian', avatar_url: null,
        content: 'Removal target', transaction_id: null, hide_amount: false, amount: null,
        image_url: 'https://example.supabase.co/storage/v1/object/public/post-images/u1/old.jpg',
        photos: [{ storage_path: 'post-images/u1/old.jpg' }],
        like_count: 0, comment_count: 0, created_at: new Date().toISOString(),
      },
    ]
    getFeedPosts.mockImplementation(() => Promise.resolve({ data: [...mockFeedPosts], error: null }))
    getRecentTransactionsForPost.mockResolvedValue({ data: [], error: null })
    supabase.auth.getSession.mockResolvedValueOnce({ data: { session: { user: MOCK_USER } } })
    render(withProviders(<Community />))
    await screen.findByText(/removal target/i)

    const ownPost = screen.getByLabelText('Post by Shou Xian')
    await user.click(within(ownPost).getByRole('button', { name: 'Edit photo' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit Photos' })
    await user.click(within(dialog).getByRole('button', { name: 'Remove photo 1' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))

    // RED destructive theme for removal
    const confirm = screen.getByRole('alertdialog')
    expect(within(confirm).getByText(/update this post.s photos\?/i)).toBeInTheDocument()
    expect(confirm.querySelector('span.rounded-full').className).toContain('expense')

    mockFeedPosts[0] = { ...mockFeedPosts[0], image_url: null, photos: [] }
    await user.click(within(confirm).getByRole('button', { name: 'Save Photo' }))

    expect(updatePost).toHaveBeenCalledWith(
      'p-own2',
      MOCK_USER.id,
      expect.objectContaining({ imageUrl: null })
    )
    expect(setPostPhotos).toHaveBeenCalledWith('p-own2', MOCK_USER.id, [])
    // The removed photo's file is deleted from Storage
    expect(deletePostImage).toHaveBeenCalledWith('u1/old.jpg')
    expect(await screen.findByText(/post photos removed/i)).toBeInTheDocument()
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
    // Confirm in the dialog (same label "Post")
    const confirm = screen.getByRole('alertdialog')
    await user.click(within(confirm).getByRole('button', { name: 'Post' }))

    expect(await within(dialog).findByText(/could not publish your post\./i)).toBeInTheDocument()
    // Nothing typed is lost; the composer stays open, confirm closed
    expect(within(dialog).getByLabelText("What's on your mind?").value).toBe('Doomed post')
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })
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

  it('accepts an incoming request: confirm dialog → loading → toast + refresh', async () => {
    const user = userEvent.setup()
    await renderFriendsAsUser()

    // Tap Accept → confirmation dialog opens first, nothing sent yet
    await user.click(screen.getByRole('button', { name: /accept/i }))
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText(/accept siti nurhaliza's request\?/i)).toBeInTheDocument()
    expect(respondToFriendRequest).not.toHaveBeenCalled()

    // The fake DB reflects the accept before confirming, so the refresh
    // after the backend call sees the new state.
    mockFriends.push({ friend_id: 'u-siti', full_name: 'Siti Nurhaliza', avatar_url: null })
    mockRequests.incoming = []

    await user.click(within(dialog).getByRole('button', { name: 'Accept' }))
    expect(respondToFriendRequest).toHaveBeenCalledWith('req-1', 'accepted')

    // Lists refresh and the success toast appears
    await screen.findByText(/my friends \(4\)/i)
    expect(await screen.findByText(/you are now friends with siti nurhaliza/i)).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(getFriendRequests).toHaveBeenCalled()
  })

  it('declines an incoming request: confirm → toast, row removed', async () => {
    const user = userEvent.setup()
    await renderFriendsAsUser()

    await user.click(screen.getByRole('button', { name: /decline/i }))
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText(/decline siti nurhaliza's request\?/i)).toBeInTheDocument()

    mockRequests.incoming = []
    await user.click(within(dialog).getByRole('button', { name: 'Decline' }))
    expect(respondToFriendRequest).toHaveBeenCalledWith('req-1', 'declined')

    expect(await screen.findByText(/friend request from siti nurhaliza declined/i)).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByText('Siti Nurhaliza')).not.toBeInTheDocument()
    })
    expect(screen.getByText(/my friends \(3\)/i)).toBeInTheDocument()
  })

  it('removes a friend via remove_friend RPC: confirm → loading → toast', async () => {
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
    expect(await screen.findByText(/removed wei jeng from friends/i)).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('shows an error toast and keeps the friend when removal fails', async () => {
    const user = userEvent.setup()
    await renderFriendsAsUser()
    removeFriend.mockResolvedValueOnce({
      data: null,
      error: { message: 'Could not remove friend right now.' },
    })

    await user.click(screen.getAllByRole('button', { name: /remove/i })[0])
    const dialog = screen.getByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Remove Friend' }))

    // Error appears in BOTH the top toast and the page error banner
    const messages = await screen.findAllByText(/could not remove friend right now\./i)
    expect(messages.length).toBe(2)
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })
    expect(screen.getByText(/my friends \(3\)/i)).toBeInTheDocument()
    expect(screen.getByText('Wei Jeng')).toBeInTheDocument()
  })

  it('cancels an outgoing request with the exact request UUID', async () => {
    const user = userEvent.setup()
    await renderFriendsAsUser()

    await user.click(screen.getByRole('button', { name: /cancel/i }))
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText(/cancel request to daniel wong\?/i)).toBeInTheDocument()

    mockRequests.outgoing = []
    await user.click(within(dialog).getByRole('button', { name: 'Cancel Request' }))

    // The REAL friend_requests.id — never a placeholder like "pending-…"
    expect(cancelFriendRequest).toHaveBeenCalledWith('req-2')
    expect(await screen.findByText(/friend request to daniel wong cancelled/i)).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByText(/requests sent/i)).not.toBeInTheDocument()
    })
    expect(screen.queryByText('Daniel Wong')).not.toBeInTheDocument()
  })

  it('renders declined requests with a Rejected badge and re-request flow', async () => {
    const user = userEvent.setup()
    await renderFriendsAsUser()

    // The declined request shows under Rejected with a badge + button
    const rejectedSection = screen.getByText(/rejected \(1\)/i).closest('section')
    expect(within(rejectedSection).getByText('Priya Raman')).toBeInTheDocument()
    expect(within(rejectedSection).getByText('Rejected')).toBeInTheDocument()
    expect(within(rejectedSection).getByRole('button', { name: /re-request/i })).toBeInTheDocument()

    // Re-request → green confirm dialog (positive icon = CheckCircle2)
    await user.click(within(rejectedSection).getByRole('button', { name: /re-request/i }))
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText(/send another request to priya raman\?/i)).toBeInTheDocument()
    expect(sendFriendRequest).not.toHaveBeenCalled()

    // The fake DB moves the row back to pending before the refresh
    mockRequests.declined = []
    mockRequests.outgoing.push({
      id: 'req-3', user_id: 'u-priya', from_user: MOCK_USER.id, to_user: 'u-priya',
      full_name: 'Priya Raman', avatar_url: null,
    })
    await user.click(within(dialog).getByRole('button', { name: 'Send Request' }))
    expect(sendFriendRequest).toHaveBeenCalledWith(MOCK_USER.id, 'u-priya')

    // Toast + the row reappears under Requests Sent as pending
    expect(await screen.findByText(/friend request sent to priya raman/i)).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByText(/rejected \(/i)).not.toBeInTheDocument()
    })
    expect(screen.getByText(/requests sent \(2\)/i)).toBeInTheDocument()
  })

  it('positive dialogs are green-themed and destructive dialogs red', async () => {
    const user = userEvent.setup()
    await renderFriendsAsUser()

    // Positive (accept): green accent on the icon chip + green confirm button
    await user.click(screen.getByRole('button', { name: /accept/i }))
    let dialog = screen.getByRole('alertdialog')
    const positiveIcon = dialog.querySelector('span.rounded-full')
    expect(positiveIcon.className).toContain('income')
    const positiveButton = within(dialog).getByRole('button', { name: 'Accept' })
    expect(positiveButton.className).toContain('income')
    // Cancel out of it (danger dialogs block Escape while not loading — fine)
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    // Destructive (remove): red accent on both icon chip and button
    await user.click(screen.getAllByRole('button', { name: /remove/i })[0])
    dialog = screen.getByRole('alertdialog')
    const dangerIcon = dialog.querySelector('span.rounded-full')
    expect(dangerIcon.className).toContain('expense')
    const dangerButton = within(dialog).getByRole('button', { name: 'Remove Friend' })
    expect(dangerButton.className).toContain('expense')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  })

  it('searches profiles, sends a request via confirm, closes modal + toast', async () => {
    const user = userEvent.setup()
    await renderFriendsAsUser()
    searchUsers.mockResolvedValue({
      data: [{ id: 'u-priya', full_name: 'Priya Raman', avatar_url: null }],
      error: null,
    })
    sendFriendRequest.mockResolvedValue({
      data: { id: 'req-priya', from_user: MOCK_USER.id, to_user: 'u-priya', created_at: new Date().toISOString() },
      error: null,
    })

    await user.click(screen.getAllByRole('button', { name: /add friend/i })[0])
    const dialog = screen.getByRole('dialog', { name: 'Add Friend' })

    await user.type(within(dialog).getByLabelText('Search users to add'), 'priya')
    expect(await within(dialog).findByText('Priya Raman')).toBeInTheDocument()
    expect(searchUsers).toHaveBeenCalledWith('priya', MOCK_USER.id)

    // Tap Add → confirmation dialog (TC-FR-04), send only on confirm
    await user.click(within(dialog).getByRole('button', { name: /^add$/i }))
    const confirm = screen.getByRole('alertdialog')
    expect(within(confirm).getByText(/send friend request to priya raman\?/i)).toBeInTheDocument()
    expect(sendFriendRequest).not.toHaveBeenCalled()

    // The fake DB gets the new outgoing row before refresh
    mockRequests.outgoing.push({
      id: 'req-priya', user_id: 'u-priya', from_user: MOCK_USER.id, to_user: 'u-priya',
      full_name: 'Priya Raman', avatar_url: null,
    })
    await user.click(within(confirm).getByRole('button', { name: 'Send Request' }))
    expect(sendFriendRequest).toHaveBeenCalledWith(MOCK_USER.id, 'u-priya')

    // Toast shows, Add Friend modal closed, request appears as pending
    expect(await screen.findByText(/friend request sent to priya raman/i)).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Add Friend' })).not.toBeInTheDocument()
    })
    expect(screen.getByText(/requests sent \(2\)/i)).toBeInTheDocument()
  })

  it('blocks adding an existing friend or pending request in search', async () => {
    const user = userEvent.setup()
    await renderFriendsAsUser()
    // Wei Jeng is an accepted friend; Siti has an incoming pending request
    searchUsers.mockResolvedValue({
      data: [
        { id: 'u-wei-jeng', full_name: 'Wei Jeng', avatar_url: null },
        { id: 'u-siti', full_name: 'Siti Nurhaliza', avatar_url: null },
      ],
      error: null,
    })

    await user.click(screen.getAllByRole('button', { name: /add friend/i })[0])
    const dialog = screen.getByRole('dialog', { name: 'Add Friend' })
    await user.type(within(dialog).getByLabelText('Search users to add'), 'e')

    // Both render with disabled chips, no Add button, nothing sent
    const list = await within(dialog).findByText('Wei Jeng')
    expect(within(dialog).getByText('Siti Nurhaliza')).toBeInTheDocument()
    expect(within(dialog).getAllByText('Friends')).toHaveLength(1)
    expect(within(dialog).getAllByText('Pending')).toHaveLength(1)
    expect(within(dialog).queryByRole('button', { name: /^add$/i })).not.toBeInTheDocument()
    expect(sendFriendRequest).not.toHaveBeenCalled()
    expect(list).toBeInTheDocument()
  })
})
