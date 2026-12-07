import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { getNotifications } from '../services/notificationService'
import { getPreferences } from '../services/profileService'

/** Notification-type → preference key. Types not listed (or an unknown
    new type) always show; the toggle defaults to true when unset. */
const TYPE_PREFS = {
  post_like: 'notify_social',
  post_comment: 'notify_social',
  friend_request: 'notify_social',
  friend_request_accepted: 'notify_social',
}

/**
 * Loads the current user's notifications, filtered by their in-app
 * notification preferences (notify_social, defaulting to on), and exposes
 * a refresh callback. The bell badge and the NotificationPanel both read
 * from this single source.
 */
export function useNotifications() {
  const { user, profile } = useAuth()
  const [notifications, setNotifications] = useState([])
  const [error, setError] = useState(null)

  const prefs = getPreferences(profile)
  const budgetAlert = useMemo(
    () =>
      prefs.notify_budget && Number(prefs.monthly_budget) > 0
        ? { key: 'monthly_budget', threshold: 0.8 }
        : null,
    [prefs.notify_budget, prefs.monthly_budget]
  )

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

  const filtered = notifications.filter((n) => {
    const prefKey = TYPE_PREFS[n.type]
    // Unknown types always show; known types respect the toggle (default on)
    return prefKey ? prefs[prefKey] !== false : true
  })

  const unreadCount = filtered.filter((n) => !n.is_read).length

  // Budget alert: when notify_budget is on and this month's spending has
  // reached 80% of the monthly target. Not a DB notification — a synthetic
  // entry surfaced at the top of the bell panel until read this session.
  const [budgetAlertRead, setBudgetAlertRead] = useState(false)
  const [monthSpent, setMonthSpent] = useState(null)

  useEffect(() => {
    if (!budgetAlert || !user) {
      Promise.resolve().then(() => setMonthSpent(null))
      return
    }
    let cancelled = false
    import('../services/expenseService')
      .then(({ getTransactions }) => getTransactions())
      .then((rows) => {
        if (cancelled) return
        const now = new Date()
        const from = new Date(now.getFullYear(), now.getMonth(), 1)
        const spent = rows
          .filter((t) => t.transaction_type === 'expense' && new Date(t.transaction_date) >= from)
          .reduce((sum, t) => sum + Number(t.amount), 0)
        setMonthSpent(spent)
      })
      .catch(() => {
        if (!cancelled) setMonthSpent(null)
      })
    return () => {
      cancelled = true
    }
  }, [budgetAlert, user])

  const budgetAlertNotification =
    budgetAlert && !budgetAlertRead && monthSpent != null && monthSpent >= budgetAlert.threshold * Number(prefs.monthly_budget)
      ? {
          id: 'budget-alert',
          type: 'budget_alert',
          ref_link: '/profile',
          is_read: false,
          created_at: new Date().toISOString(),
          message: `You've spent ${Math.round((monthSpent / Number(prefs.monthly_budget)) * 100)}% of your monthly budget.`,
        }
      : null

  const visible = budgetAlertNotification ? [budgetAlertNotification, ...filtered] : filtered

  return {
    notifications: visible,
    unreadCount: unreadCount + (budgetAlertNotification ? 1 : 0),
    refresh,
    error,
    markBudgetAlertRead: () => setBudgetAlertRead(true),
  }
}
