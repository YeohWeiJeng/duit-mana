import { useAuth } from '../../hooks/useAuth'

export default function Dashboard() {
  const { user, profile, logout } = useAuth()

  return (
    <div className="p-8">
      <h1 className="text-2xl font-bold">Dashboard</h1>
      <p className="mt-2 text-slate-600">
        Logged in as: {profile?.full_name || user?.email}
      </p>
      <button
        onClick={logout}
        className="mt-4 rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
      >
        Log Out (temporary test button)
      </button>
    </div>
  )
}
