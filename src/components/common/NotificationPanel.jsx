import { useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, Heart, MessageCircle, Target, UserPlus, UserCheck } from 'lucide-react'
import { markNotificationRead, markAllNotificationsRead } from '../../services/notificationService'
import Button from './Button'

const TYPE_CONFIG = {
  friend_request: {
    icon: UserPlus,
    color: 'text-accent',
    bg: 'bg-accent/15',
    to: '/friends',
    title: 'New friend request',
  },
  friend_request_accepted: {
    icon: UserCheck,
    color: 'text-income',
    bg: 'bg-income/15',
    to: '/friends',
    title: 'Friend request accepted',
  },
  post_like: {
    icon: Heart,
    color: 'text-expense',
    bg: 'bg-teal',
    to: '/community',
    title: 'Someone liked your post',
  },
  post_comment: {
    icon: MessageCircle,
    color: 'text-primary',
    bg: 'bg-primary-light/40',
    to: '/community',
    title: 'New comment on your post',
  },
  // Synthetic in-app alert from useNotifications (no DB row)
  budget_alert: {
    icon: Target,
    color: 'text-expense',
    bg: 'bg-expense/15',
    to: '/profile',
    title: 'Budget alert',
  },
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
 * Dropdown panel behind the navbar bell. Renders the logged-in user's
 * REAL notifications from Supabase (written by DB triggers — migration
 * 007). Clicking a notification marks it read and navigates to its
 * ref_link route. Rendered through a portal so the navbar's
 * backdrop-blur cannot trap its fixed positioning.
 */
export default function NotificationPanel({ open, onClose, items = [], onRefresh, markBudgetAlertRead }) {
  const navigate = useNavigate()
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

  async function handleNotificationClick(n) {
    // Synthetic budget alert has no DB row to mark read
    if (n.type === 'budget_alert') {
      markBudgetAlertRead?.()
      if (n.ref_link) navigate(n.ref_link)
      onClose?.()
      return
    }
    if (!n.is_read) {
      try {
        await markNotificationRead(n.id)
        onRefresh?.()
      } catch {
        /* non-blocking: still navigate */
      }
    }
    if (n.ref_link) navigate(n.ref_link)
    onClose?.()
  }

  async function handleMarkAllRead() {
    try {
      await markAllNotificationsRead()
      onRefresh?.()
    } catch {
      /* non-blocking */
    }
  }

  const unreadCount = items.filter((n) => !n.is_read).length

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50" role="presentation">
      <div
        ref={panelRef}
        role="dialog"
        aria-label="Notifications"
        className="absolute inset-x-2 top-16 mx-auto w-auto max-w-sm overflow-hidden rounded-3xl border border-primary-light/60 bg-white shadow-[0_24px_48px_rgba(17,17,17,0.2)] sm:inset-x-auto sm:right-4 sm:w-80"
      >
        <div className="flex items-center justify-between border-b border-primary-light/50 px-4 py-3">
          <h2 className="text-sm font-semibold text-ink">Notifications</h2>
          <div className="flex items-center gap-2">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="text-xs font-medium text-primary hover:underline"
              >
                Mark all read
              </button>
            )}
            <span className="text-xs font-medium text-primary">{unreadCount} new</span>
          </div>
        </div>

        <ul className="max-h-80 overflow-y-auto">
          {items.length === 0 && (
            <li className="px-4 py-8 text-center text-sm text-ink/50">
              No notifications yet
            </li>
          )}
          {items.map((n) => {
            const config = TYPE_CONFIG[n.type] ?? {
              icon: MessageCircle,
              color: 'text-ink/60',
              bg: 'bg-primary-light/40',
              to: '/',
              title: 'Notification',
            }
            const Icon = config.icon
            return (
              <li key={n.id} className={n.is_read ? '' : 'bg-periwinkle/30'}>
                <button
                  type="button"
                  onClick={() => handleNotificationClick(n)}
                  className="flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-primary-light/20"
                >
                  <span
                    className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${config.bg} ${config.color}`}
                  >
                    <Icon size={16} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-medium text-ink">
                        {config.title}
                      </span>
                      <span className="shrink-0 text-xs text-ink/40">
                        {timeAgo(n.created_at)}
                      </span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-ink/60">
                      {n.is_read ? 'View' : 'Tap to view'}
                    </span>
                  </span>
                  {!n.is_read && (
                    <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-accent" />
                  )}
                </button>
              </li>
            )
          })}
        </ul>

        {items.length > 0 && unreadCount > 0 && (
          <div className="border-t border-primary-light/50 px-4 py-2">
            <Button size="sm" variant="secondary" className="w-full" onClick={handleMarkAllRead}>
              <Check size={14} />
              Mark all read
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
