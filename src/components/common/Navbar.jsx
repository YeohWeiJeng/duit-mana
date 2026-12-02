import { Bell, Search } from 'lucide-react'
import profile from '../../data/mock/profile.json'
import notifications from '../../data/mock/notifications.json'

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
 * Top bar: search on desktop, notifications, and the user chip. Data is
 * mock for now — Phase 2+ replaces it with live data.
 */
export default function Navbar({ title }) {
  const me = profile[0]
  const unreadCount = notifications.filter((n) => !n.is_read).length

  return (
    <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-primary-light/60 bg-white/80 px-4 py-3 backdrop-blur sm:px-6 lg:gap-6">
      <h1 className="text-lg font-bold text-ink">{title}</h1>

      <div className="relative ml-auto hidden max-w-xs flex-1 md:block">
        <Search
          size={16}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/40"
        />
        <input
          type="search"
          placeholder="Search"
          aria-label="Search"
          className="w-full rounded-full border border-primary-light/80 bg-primary-light/20 py-2 pl-9 pr-4 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary focus:bg-white"
        />
      </div>

      <button
        type="button"
        aria-label={`Notifications (${unreadCount} unread)`}
        className="relative flex h-10 w-10 items-center justify-center rounded-full text-ink/60 transition hover:bg-periwinkle/50 hover:text-ink"
      >
        <Bell size={20} />
        {unreadCount > 0 && (
          <span className="absolute right-1.5 top-1.5 flex h-2.5 w-2.5 rounded-full bg-accent" />
        )}
      </button>

      <div className="flex items-center gap-2">
        <Avatar name={me.full_name} />
        <span className="hidden text-sm font-medium text-ink lg:inline">
          {me.full_name}
        </span>
      </div>
    </header>
  )
}
