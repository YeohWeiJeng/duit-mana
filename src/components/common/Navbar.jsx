import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, Menu } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { MobileDrawer } from './Sidebar'
import NotificationPanel from './NotificationPanel'
import { useNotifications } from '../../hooks/useNotifications'
import profile from '../../data/mock/profile.json'

const AVATAR_COLORS = ['bg-primary-light', 'bg-accent/30', 'bg-teal', 'bg-periwinkle']

/** Colored initial avatar — teal/sky like the design mockup. */
export function Avatar({ name, size = 'md', colorIndex }) {
  const initials = (name || '?')
    .split(' ')
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
  const color = AVATAR_COLORS[colorIndex ?? 0] ?? AVATAR_COLORS[0]
  const dimension = size === 'lg' ? 'h-12 w-12 text-base' : 'h-9 w-9 text-sm'
  return (
    <span
      className={`flex ${dimension} shrink-0 items-center justify-center rounded-full font-semibold text-ink ${color}`}
      aria-hidden="true"
    >
      {initials}
    </span>
  )
}

/**
 * Top bar: title (and hamburger on mobile) on the left, notifications and
 * the user chip pinned to the right. The avatar links to the profile.
 */
export default function Navbar({ title }) {
  const { profile: authProfile } = useAuth()
  // Fall back to the mock name until auth state resolves
  const me = authProfile ?? profile[0]
  const { notifications, unreadCount, refresh } = useNotifications()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)

  return (
    <header className="z-30 flex shrink-0 items-center gap-3 border-b border-primary-light/60 bg-white/90 px-4 py-3 backdrop-blur sm:px-6">
      <button
        type="button"
        aria-label="Open menu"
        onClick={() => setDrawerOpen(true)}
        className="flex h-10 w-10 items-center justify-center rounded-full text-ink/70 transition hover:bg-periwinkle/50 hover:text-ink md:hidden"
      >
        <Menu size={22} />
      </button>

      <h1 className="text-lg font-bold text-ink">{title}</h1>

      <div className="ml-auto flex items-center gap-2 sm:gap-3">
        <button
          type="button"
          aria-label={`Notifications (${unreadCount} unread)`}
          aria-expanded={notifOpen}
          onClick={() => setNotifOpen((v) => !v)}
          className="relative flex h-10 w-10 items-center justify-center rounded-full text-ink/60 transition hover:bg-periwinkle/50 hover:text-ink"
        >
          <Bell size={20} />
          {unreadCount > 0 && (
            <span className="absolute right-1.5 top-1.5 flex h-2.5 w-2.5 rounded-full bg-accent" />
          )}
        </button>

        <Link
          to="/profile"
          aria-label="Your profile"
          className="flex items-center gap-2 rounded-full p-1 pr-2 transition hover:bg-periwinkle/50"
        >
          <Avatar name={me.full_name} />
          <span className="hidden text-sm font-medium text-ink lg:inline">
            {me.full_name}
          </span>
        </Link>
      </div>

      <MobileDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
      <NotificationPanel
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        items={notifications}
        onRefresh={refresh}
      />
    </header>
  )
}
