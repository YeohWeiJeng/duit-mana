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

import { AuthProvider } from '../contexts/AuthContext'
import { FabProvider } from '../components/common/FabContext'
import Community from '../pages/community/Community'
import Friends from '../pages/community/Friends'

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
  it('lists friends, incoming and outgoing requests', () => {
    render(withProviders(<Friends />))

    expect(screen.getByText('Wei Jeng')).toBeInTheDocument()
    expect(screen.getByText('Siti Nurhaliza')).toBeInTheDocument() // incoming
    expect(screen.getByText('Daniel Wong')).toBeInTheDocument() // outgoing
    expect(screen.getByText(/friend requests \(1\)/i)).toBeInTheDocument()
    expect(screen.getByText(/my friends \(3\)/i)).toBeInTheDocument()
  })

  it('accepts an incoming request into the friends list', async () => {
    const user = userEvent.setup()
    render(withProviders(<Friends />))

    await user.click(screen.getByRole('button', { name: /accept/i }))

    expect(screen.getByText(/my friends \(4\)/i)).toBeInTheDocument()
    expect(screen.queryByText(/friend requests/i)).not.toBeInTheDocument()
  })

  it('declines an incoming request', async () => {
    const user = userEvent.setup()
    render(withProviders(<Friends />))

    await user.click(screen.getByRole('button', { name: /decline/i }))

    expect(screen.queryByText('Siti Nurhaliza')).not.toBeInTheDocument()
    expect(screen.getByText(/my friends \(3\)/i)).toBeInTheDocument()
  })

  it('removes a friend only after confirming', async () => {
    const user = userEvent.setup()
    render(withProviders(<Friends />))

    // First Remove click opens the confirmation dialog, nothing deleted yet
    await user.click(screen.getAllByRole('button', { name: /remove/i })[0])
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText(/will be removed from your friends list/i)).toBeInTheDocument()
    expect(screen.getByText(/my friends \(3\)/i)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Remove Friend' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByText(/my friends \(2\)/i)).toBeInTheDocument()
  })

  it('searches the directory and sends a friend request', async () => {
    const user = userEvent.setup()
    render(withProviders(<Friends />))

    await user.click(screen.getAllByRole('button', { name: /add friend/i })[0])
    const dialog = screen.getByRole('dialog', { name: 'Add Friend' })

    await user.type(within(dialog).getByLabelText('Search users to add'), 'priya')
    expect(within(dialog).getByText('Priya Raman')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: /add\b/i }))
    // Sent requests move out of the directory and appear as pending
    expect(within(dialog).queryByText('Priya Raman')).not.toBeInTheDocument()
    expect(screen.getByText(/requests sent \(2\)/i)).toBeInTheDocument()
  })
})
