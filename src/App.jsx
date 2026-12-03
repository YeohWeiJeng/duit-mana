import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { lazy, Suspense } from 'react'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import { FabProvider } from './components/common/FabContext'
import Login from './pages/auth/Login'
import Register from './pages/auth/Register'
import Dashboard from './pages/dashboard/Dashboard'
import Expenses from './pages/expenses/Expenses'
import ReceiptScan from './pages/expenses/ReceiptScan'
import Community from './pages/community/Community'
import Friends from './pages/community/Friends'
import Groups from './pages/groups/Groups'
import GroupDetails from './pages/groups/GroupDetails'
import Profile from './pages/profile/Profile'

// Analytics pulls in the Recharts bundle (~500 kB) — lazy-load it so the
// chart code only downloads when someone opens the page.
const Analytics = lazy(() => import('./pages/analytics/Analytics'))

function ChartFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F0F7FB] text-ink/50">
      Loading charts…
    </div>
  )
}

// Blocks private pages until the user logs in
function ProtectedRoute({ children }) {
  const { user, loading } = useAuth()

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F0F7FB] text-ink/50">
        Loading...
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace />
  }

  return children
}

// Sends logged-in users away from the auth pages
function PublicOnlyRoute({ children }) {
  const { user, loading } = useAuth()

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F0F7FB] text-ink/50">
        Loading...
      </div>
    )
  }

  if (user) {
    return <Navigate to="/" replace />
  }

  return children
}

function App() {
  return (
    <AuthProvider>
      <FabProvider>
        <BrowserRouter>
          <Routes>
          <Route path="/login" element={<PublicOnlyRoute><Login /></PublicOnlyRoute>} />
          <Route path="/register" element={<PublicOnlyRoute><Register /></PublicOnlyRoute>} />

          <Route path="/" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
          <Route path="/expenses" element={<ProtectedRoute><Expenses /></ProtectedRoute>} />
          <Route path="/expenses/scan" element={<ProtectedRoute><ReceiptScan /></ProtectedRoute>} />
          <Route path="/community" element={<ProtectedRoute><Community /></ProtectedRoute>} />
          <Route path="/friends" element={<ProtectedRoute><Friends /></ProtectedRoute>} />
          <Route path="/groups" element={<ProtectedRoute><Groups /></ProtectedRoute>} />
          <Route path="/groups/:id" element={<ProtectedRoute><GroupDetails /></ProtectedRoute>} />
          <Route
            path="/analytics"
            element={
              <ProtectedRoute>
                <Suspense fallback={<ChartFallback />}>
                  <Analytics />
                </Suspense>
              </ProtectedRoute>
            }
          />
          <Route path="/profile" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
          <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </FabProvider>
    </AuthProvider>
  )
}

export default App
