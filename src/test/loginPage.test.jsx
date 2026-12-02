import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

// The Login page calls Supabase on submit; in tests we only check rendering,
// so replace the client with a stub that never touches the network.
vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signInWithPassword: vi.fn(),
    },
  },
}))

import { AuthProvider } from '../contexts/AuthContext'
import Login from '../pages/auth/Login'

// The auth pages are the only fully built screens so far — this guards
// against future UI changes accidentally breaking their render.
describe('Login page', () => {
  it('renders the app name and form fields', () => {
    render(
      <MemoryRouter>
        <AuthProvider>
          <Login />
        </AuthProvider>
      </MemoryRouter>
    )

    expect(screen.getByRole('heading', { name: /duit mana/i })).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toBeInTheDocument()
    expect(screen.getByLabelText('Password')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Log In' })).toBeInTheDocument()
  })

  it('links to the register page', () => {
    render(
      <MemoryRouter>
        <AuthProvider>
          <Login />
        </AuthProvider>
      </MemoryRouter>
    )

    expect(screen.getByRole('link', { name: /register/i })).toHaveAttribute(
      'href',
      '/register'
    )
  })
})
