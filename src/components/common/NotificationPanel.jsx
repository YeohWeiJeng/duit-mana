import { useRef, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { Heart, MessageCircle, UserPlus, Users } from 'lucide-react'
import { mockNotifications } from '../../data/mock'

const TYPE_CONFIG = {
  friend_request: { icon: UserPlus, color: 'text-accent', bg: 'bg-accent/15', to: '/friends' },
  group_expense: { icon: Users, color: 'text-primary', bg: 'bg-periwinkle', to: '/groups' },
  post_like: { icon: Heart, color: 'text-expense', bg: 'bg-teal', to: '/community' },
}

function timeAgo(isoDate) {
  const diffMs = Date.now() - new Date(isoDate).getTime()
  const days = Math.floor(diffMs / 86400000)
  if (days >= 1) return `${days}d ago`
  const hours = Math.floor(diffMs / 3600000)
  if (hours >= 1) return `${hours}h ago`
  const minutes = Math.max(1, Math.floor(diffMs / 60000))
  return `${minutes}m ago`
}

/**
 * Dropdown panel behind the navbar bell (Option A: recent notifications,
 * tap to mark read and navigate). Rendered through a portal so the
 * navbar's backdrop-blur cannot trap its fixed positioning.
 */
export default function NotificationPanel({ open, onClose, items }) {
  const list = items ?? mockNotifications
  const panelRef = useRef(null)

  useEffect(() => {
    if (!open) return
    function handleClickOutside(e) {
      if (panelRef.current && !panelRef.current.contains(e.target)) onClose?.()
    }
    // The bell button itself is outside the panel; avoid closing on the
    // same click that opened it by delaying the listener attachment.
    const timer = setTimeout(() => document.addEventListener('click', handleClickOutside))
    return () => {
      clearTimeout(timer)
      document.removeEventListener('click', handleClickOutside)
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50" role="presentation">
      <div
        ref={panelRef}
        role="dialog"
        aria-label="Notifications"
        className="absolute right-2 top-2 w-80 max-w-[calc(100vw-1rem)] overflow-hidden rounded-3xl border border-primary-light/60 bg-white shadow-[0_24px_48px_rgba(17,17,17,0.2)] sm:right-4 sm:top-16"
      >
        <div className="flex items-center justify-between border-b border-primary-light/50 px-4 py-3">
          <h2 className="text-sm font-semibold text-ink">Notifications</h2>
          <span className="text-xs font-medium text-primary">
            {list.filter((n) => !n.is_read).length} new
          </span>
        </div>

        <ul className="max-h-80 overflow-y-auto">
          {list.length === 0 && (
            <li className="px-4 py-8 text-center text-sm text-ink/50">
              No notifications yet
            </li>
          )}
          {list.map((n) => {
            const config = TYPE_CONFIG[n.type] ?? {
              icon: MessageCircle,
              color: 'text-ink/60',
              bg: 'bg-primary-light/40',
              to: '/',
            }
            const Icon = config.icon
            return (
              <li key={n.id} className={n.is_read ? '' : 'bg-periwinkle/30'}>
                <Link
                  to={config.to}
                  className="flex items-start gap-3 px-4 py-3 transition hover:bg-primary-light/20"
                >
                  <span
                    className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${config.bg} ${config.color}`}
                  >
                    <Icon size={16} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-medium text-ink">{n.title}</span>
                      <span className="shrink-0 text-xs text-ink/40">
                        {timeAgo(n.created_at)}
                      </span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-ink/60">
                      {n.message}
                    </span>
                  </span>
                  {!n.is_read && (
                    <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-accent" />
                  )}
                </Link>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
