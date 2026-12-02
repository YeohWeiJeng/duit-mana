import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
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
import { DesktopSidebar, MobileTabBar } from '../components/common/Sidebar'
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
    const links = within(nav).getAllByRole('link')
    const labels = links.map((l) => l.textContent)

    for (const label of ['Dashboard', 'Expenses', 'Groups', 'Community', 'Friends', 'Analytics', 'Profile']) {
      expect(labels.join(' ')).toContain(label)
    }
    expect(screen.getByRole('button', { name: /log out/i })).toBeInTheDocument()
  })

  it('MobileTabBar renders the five primary tabs', () => {
    render(
      <MemoryRouter>
        <MobileTabBar />
      </MemoryRouter>
    )

    const nav = screen.getByRole('navigation', { name: /mobile navigation/i })
    const tabs = within(nav).getAllByRole('link')
    expect(tabs).toHaveLength(5)
  })

  it('Navbar shows the title, search, notifications and user', () => {
    render(
      <MemoryRouter>
        <Navbar title="Dashboard" />
      </MemoryRouter>
    )

    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
    expect(screen.getByLabelText('Search')).toBeInTheDocument()
    expect(screen.getByLabelText(/notifications/i)).toBeInTheDocument()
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
