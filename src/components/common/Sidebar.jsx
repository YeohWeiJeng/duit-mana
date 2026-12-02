import { NavLink, useNavigate } from 'react-router-dom'
import { LogOut, Wallet } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { NAV_ITEMS } from './navItems'

const activeClass =
  'bg-white text-primary shadow-[0_4px_12px_rgba(17,17,17,0.15)]'
const inactiveClass = 'text-white/70 hover:bg-white/10 hover:text-white'

/** Desktop: indigo icon rail with the active item in a white rounded square. */
export function DesktopSidebar() {
  const { logout } = useAuth()
  const navigate = useNavigate()

  async function handleLogout() {
    await logout()
    navigate('/login')
  }

  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-20 flex-col items-center bg-primary py-6 md:flex lg:w-60 lg:items-stretch lg:px-4">
      <NavLink to="/" className="mb-8 flex items-center justify-center gap-3 lg:justify-start lg:px-2">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15">
          <Wallet className="h-6 w-6 text-white" />
        </div>
        <span className="hidden text-lg font-bold text-white lg:block">
          Duit Mana?
        </span>
      </NavLink>

      <nav aria-label="Main navigation" className="flex flex-1 flex-col gap-2">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              `flex items-center justify-center gap-3 rounded-2xl px-3 py-3 text-sm font-medium transition lg:justify-start ${
                isActive ? activeClass : inactiveClass
              }`
            }
          >
            {item.label}
          </NavLink>
        ))}
      </nav>

      <button
        type="button"
        onClick={handleLogout}
        className={`mt-4 flex items-center justify-center gap-3 rounded-2xl px-3 py-3 text-sm font-medium transition lg:justify-start ${inactiveClass}`}
      >
        <LogOut size={18} />
        <span className="hidden lg:inline">Log Out</span>
      </button>
    </aside>
  )
}

/** Mobile: bottom tab bar with the five primary destinations. */
export function MobileTabBar() {
  const mobileItems = NAV_ITEMS.filter((item) => item.mobile)

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-40 flex justify-around bg-primary pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {mobileItems.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          className={({ isActive }) =>
            `flex flex-1 flex-col items-center gap-1 py-2.5 text-xs font-medium ${
              isActive ? 'bg-white/15 text-white' : 'text-white/70'
            }`
          }
        >
          {item.label}
        </NavLink>
      ))}
    </nav>
  )
}
