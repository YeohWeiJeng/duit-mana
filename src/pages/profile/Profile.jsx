import { useNavigate } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import PlaceholderPage from '../../components/common/PlaceholderPage'
import Button from '../../components/common/Button'
import { useAuth } from '../../contexts/AuthContext'

export default function Profile() {
  const { logout } = useAuth()
  const navigate = useNavigate()

  async function handleLogout() {
    await logout()
    navigate('/login')
  }

  return (
    <MainLayout title="Profile">
      <div className="mx-auto max-w-2xl space-y-6">
        <PlaceholderPage
          title="Profile"
          note="Your profile details and settings."
        />
        {/* Desktop has logout in the sidebar; this covers mobile users. */}
        <div className="flex justify-center md:hidden">
          <Button variant="danger" size="lg" onClick={handleLogout}>
            <LogOut size={18} />
            Log Out
          </Button>
        </div>
      </div>
    </MainLayout>
  )
}
