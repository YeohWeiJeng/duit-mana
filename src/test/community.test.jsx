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
  }
})

import { supabase } from '../lib/supabaseClient'
import {
  getFriends,
  getFriendRequests,
  searchUsers,
  sendFriendRequest,
  removeFriend,
} from '../services/socialService'
import { AuthProvider } from '../contexts/AuthContext'
import { FabProvider } from '../components/common/FabContext'
import Community from '../pages/community/Community'
import Friends from '../pages/community/Friends'

const MOCK_USER = { id: '11111111-2222-3333-4444-555555555555', email: 'tester@duit.mana' }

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
  it('renders all mock posts with authors and like counts', () => {
    render(withProviders(<Community />))

    expect(screen.getByText('Wei Jeng')).toBeInTheDocument()
    expect(screen.getByText('Jason Tan')).toBeInTheDocument()
    expect(screen.getByText('Amirah Zulkifli')).toBeInTheDocument()
    expect(screen.getByText(/home-cooked food/i)).toBeInTheDocument()
  })

  it('hides the amount on privacy-flagged posts but shows others', () => {
    render(withProviders(<Community />))

    // Jason's post shows its amount; Amirah's hides it despite having one
    expect(screen.getByText(/RM 28\.00/)).toBeInTheDocument()
    expect(screen.getAllByText(/shared this transaction privately/i).length).toBeGreaterThan(0)
  })

  it('toggles a like and updates the count', async () => {
    const user = userEvent.setup()
    render(withProviders(<Community />))

    const weiJengPost = screen.getByLabelText('Post by Wei Jeng')
    const likeButton = within(weiJengPost).getByRole('button', { name: /12/ })
    expect(likeButton).toHaveAttribute('aria-pressed', 'false')

    await user.click(likeButton)
    expect(likeButton).toHaveAttribute('aria-pressed', 'true')
    expect(within(weiJengPost).getByRole('button', { name: /13/ })).toBeInTheDocument()
  })

  it('opens the comment section and adds a comment', async () => {
    const user = userEvent.setup()
    render(withProviders(<Community />))

    const jasonPost = screen.getByLabelText('Post by Jason Tan')
    await user.click(within(jasonPost).getByRole('button', { name: /2/ }))

    expect(within(jasonPost).getByLabelText('Write a comment')).toBeInTheDocument()
    await user.type(within(jasonPost).getByLabelText('Write a comment'), 'Nice!')
    await user.click(within(jasonPost).getByRole('button', { name: 'Send comment' }))

    expect(within(jasonPost).getByText('Nice!')).toBeInTheDocument()
    expect(within(jasonPost).getByText('Shou Xian')).toBeInTheDocument()
  })

  it('creates a new post with an attached transaction via the composer', async () => {
    const user = userEvent.setup()
    render(withProviders(<Community />))

    await user.click(screen.getByRole('button', { name: /write a post/i }))
    const dialog = screen.getByRole('dialog', { name: 'New Post' })
    await user.type(within(dialog).getByLabelText("What's on your mind?"), 'My first post')

    // Recent-5 picker: default list is capped and shows a count hint
    const list = within(dialog).getByLabelText('Transactions to attach')
    expect(within(list).getAllByRole('button')).toHaveLength(5)
    expect(within(dialog).getByText(/showing 5 most recent/i)).toBeInTheDocument()

    await user.click(within(list).getByRole('button', { name: /Nasi lemak/ }))
    // Hide-amount toggle appears only once a transaction is attached
    expect(within(dialog).getByLabelText(/hide the amount/i)).toBeInTheDocument()
    await user.click(within(dialog).getByLabelText(/hide the amount/i))
    await user.click(within(dialog).getByRole('button', { name: 'Post' }))

    expect(screen.getByText('My first post')).toBeInTheDocument()
    // Hidden amount → privacy note (Amirah's mock post has one too)
    // Hidden amounts: Amirah + my TNG top-up seed + the new one
    expect(screen.getAllByText(/shared this transaction privately/i).length).toBe(3)
  })

  it('searches all transactions to attach older ones', async () => {
    const user = userEvent.setup()
    render(withProviders(<Community />))

    await user.click(screen.getByRole('button', { name: /write a post/i }))
    const dialog = screen.getByRole('dialog', { name: 'New Post' })

    await user.type(
      within(dialog).getByLabelText('Search transactions to attach'),
      'movie'
    )
    const list = within(dialog).getByLabelText('Transactions to attach')
    expect(within(list).getByRole('button', { name: /Movie ticket/ })).toBeInTheDocument()
    expect(within(dialog).getByText(/1 matching transaction/i)).toBeInTheDocument()

    await user.click(within(list).getByRole('button', { name: /Movie ticket/ }))
    expect(within(list).getByRole('button', { name: /Movie ticket/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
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
