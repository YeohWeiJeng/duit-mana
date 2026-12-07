import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { getNotifications } from '../services/notificationService'

/**
 * Loads the current user's notifications and exposes a refresh callback.
 * Re-fetches whenever the logged-in user changes. The bell badge and the
 * NotificationPanel both read from this single source.
 */
export function useNotifications() {
  const { user } = useAuth()
  const [notifications, setNotifications] = useState([])
  const [error, setError] = useState(null)

  const refresh = useCallback(() => {
    let cancelled = false
    if (!user) {
      // Clear asynchronously to stay out of the effect's sync path
      Promise.resolve().then(() => {
        if (!cancelled) setNotifications([])
      })
      return () => {
        cancelled = true
      }
    }
    getNotifications()
      .then((rows) => {
        if (!cancelled) {
          setNotifications(rows)
          setError(null)
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err.message ?? 'Could not load notifications.')
      })
    return () => {
      cancelled = true
    }
  }, [user])

  useEffect(() => {
    const cancel = refresh()
    return cancel
  }, [refresh])

  const unreadCount = notifications.filter((n) => !n.is_read).length

  return { notifications, unreadCount, refresh, error }
}
