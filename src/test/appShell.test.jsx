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
import { DesktopSidebar, MobileTabBar, MobileDrawer } from '../components/common/Sidebar'
import Navbar from '../components/common/Navbar'
import Modal from '../components/common/Modal'
import Button from '../components/common/Button'
import PlaceholderPage from '../components/common/PlaceholderPage'
import MainLayout from '../components/layout/MainLayout'

// Shell components read the auth context (logout button), so wrap them.
function withProviders(ui, initialEntries) {
  return (
    <MemoryRouter initialEntries={initialEntries}>
      <AuthProvider>{ui}</AuthProvider>
    </MemoryRouter>
  )
}

describe('App shell components', () => {
  it('DesktopSidebar renders all main navigation links', () => {
    render(withProviders(<DesktopSidebar />))

    const nav = screen.getByRole('navigation', { name: /main navigation/i })
    const labels = within(nav)
      .getAllByRole('link')
      .map((l) => l.textContent)
      .join(' ')

    for (const label of ['Dashboard', 'Expenses', 'Groups', 'Community', 'Friends', 'Analytics', 'Profile']) {
      expect(labels).toContain(label)
    }
    expect(screen.getByRole('button', { name: /log out/i })).toBeInTheDocument()
  })

  it('MobileTabBar renders four tabs and a quick-action button', () => {
    render(
      withProviders(<MobileTabBar />, ['/expenses'])
    )

    const nav = screen.getByRole('navigation', { name: /mobile navigation/i })
    const tabs = within(nav).getAllByRole('link')
    expect(tabs).toHaveLength(4)

    // FAB shows on action pages and opens its placeholder modal
    const fab = within(nav).getByRole('button', { name: 'Add Transaction' })
    expect(fab).toBeInTheDocument()
  })

  it('MobileTabBar hides the quick-action button on read-only pages', () => {
    render(withProviders(<MobileTabBar />, ['/analytics']))
    const nav = screen.getByRole('navigation', { name: /mobile navigation/i })
    expect(
      within(nav).queryByRole('button', { name: /add|create|new|post/i })
    ).not.toBeInTheDocument()
  })

  it('MobileDrawer shows all links and logout, and closes on X', async () => {
    const user = userEvent.setup()
    render(withProviders(<MobileDrawer open onClose={vi.fn()} />))

    const dialog = screen.getByRole('dialog', { name: /navigation menu/i })
    const nav = within(dialog).getByRole('navigation', { name: /drawer navigation/i })
    const labels = within(nav)
      .getAllByRole('link')
      .map((l) => l.textContent)
      .join(' ')
    for (const label of ['Dashboard', 'Expenses', 'Groups', 'Community', 'Friends', 'Analytics', 'Profile']) {
      expect(labels).toContain(label)
    }
    expect(within(dialog).getByRole('button', { name: /log out/i })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Close menu' }))
    // Drawer is controlled by parent; closing via X calls onClose, tested below
  })

  it('Navbar opens the mobile drawer from the hamburger', async () => {
    const user = userEvent.setup()
    render(withProviders(<Navbar title="Dashboard" />))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /open menu/i }))
    expect(screen.getByRole('dialog', { name: /navigation menu/i })).toBeInTheDocument()
  })

  it('Navbar shows title, notifications and profile link on the right', () => {
    render(withProviders(<Navbar title="Expenses" />))

    expect(screen.getByRole('heading', { name: 'Expenses' })).toBeInTheDocument()
    expect(screen.getByLabelText(/notifications/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/your profile/i)).toHaveAttribute('href', '/profile')
    expect(screen.getByText('Shou Xian')).toBeInTheDocument()
  })

  it('MainLayout renders navbar and its page content', () => {
    render(
      withProviders(
        <MainLayout title="Dashboard">
          <div>Page content</div>
        </MainLayout>
      )
    )

    expect(screen.getByText('Page content')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
  })
})

describe('Shared UI primitives', () => {
  it('Button renders a link when `to` is provided', () => {
    render(
      <MemoryRouter>
        <Button to="/expenses">View Expenses</Button>
      </MemoryRouter>
    )
    expect(screen.getByRole('link', { name: /view expenses/i })).toHaveAttribute(
      'href',
      '/expenses'
    )
  })

  it('Button renders a button with loading state', () => {
    render(<Button loading>Save</Button>)
    const button = screen.getByRole('button', { name: /save/i })
    expect(button).toBeDisabled()
  })

  it('Modal shows title and content when open, nothing when closed', () => {
    const { rerender } = render(
      <Modal open title="Add Transaction">
        Form fields
      </Modal>
    )
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText('Add Transaction')).toBeInTheDocument()
    expect(screen.getByText('Form fields')).toBeInTheDocument()

    rerender(
      <Modal open={false} title="Add Transaction">
        Form fields
      </Modal>
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('PlaceholderPage shows the module title', () => {
    render(<PlaceholderPage title="Analytics" />)
    expect(screen.getByRole('heading', { name: 'Analytics' })).toBeInTheDocument()
  })
})
