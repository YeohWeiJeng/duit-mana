import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Eye, EyeOff, Loader2, LogIn, Wallet } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'

export default function Login() {
  const navigate = useNavigate()
  const { login } = useAuth()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')

    if (!email || !password) {
      setError('Please fill in your email and password.')
      return
    }

    setLoading(true)
    try {
      await login(email.trim(), password)
      navigate('/')
    } catch (err) {
      setError(
        err.message === 'Invalid login credentials'
          ? 'Wrong email or password. Please try again.'
          : err.message
      )
    } finally {
      setLoading(false)
    }
  }

  const inputClass =
    'w-full rounded-xl border border-primary-light bg-white px-4 py-3 text-ink placeholder-ink/40 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-primary-light/60 via-[#F0F7FB] to-periwinkle/60 px-4 py-10">
      <div className="w-full max-w-md">
        {/* Logo / App name */}
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary shadow-[0_8px_24px_rgba(62,54,176,0.35)]">
            <Wallet className="h-7 w-7 text-white" />
          </div>
          <h1 className="text-3xl font-bold text-ink">Duit Mana?</h1>
          <p className="mt-2 text-ink/60">
            Log in to track where your money goes
          </p>
        </div>

        {/* Login form */}
        <form
          onSubmit={handleSubmit}
          className="rounded-3xl border border-white bg-white/90 p-6 shadow-[0_8px_24px_rgba(17,17,17,0.08)] backdrop-blur sm:p-8"
        >
          {error && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-expense/30 bg-expense/10 px-4 py-3 text-sm text-expense"
            >
              {error}
            </div>
          )}

          <label htmlFor="email" className="mb-1 block text-sm font-medium text-ink/80">
            Email
          </label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className={`mb-4 ${inputClass}`}
          />

          <label htmlFor="password" className="mb-1 block text-sm font-medium text-ink/80">
            Password
          </label>
          <div className="relative mb-6">
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Your password"
              className={inputClass}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-ink/40 hover:text-ink/70"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 font-semibold text-white transition hover:bg-primary/90 disabled:opacity-60"
          >
            {loading ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <LogIn className="h-5 w-5" />
            )}
            {loading ? 'Logging in...' : 'Log In'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-ink/60">
          Don't have an account?{' '}
          <Link to="/register" className="font-semibold text-primary hover:text-primary/80">
            Register
          </Link>
        </p>
      </div>
    </div>
  )
}
