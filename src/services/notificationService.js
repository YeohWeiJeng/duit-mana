import { supabase } from '../lib/supabaseClient'

/**
 * notificationService — read/mark-read for the current user's
 * notifications. Rows are written by SECURITY DEFINER DB triggers
 * (migration 007: friend requests, likes, comments); clients never
 * insert notifications directly.
 */

/** Fetches the current user's notifications, newest first. */
export async function getNotifications() {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return []

  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) throw error
  return data ?? []
}

/** Marks a single notification as read. */
export async function markNotificationRead(id) {
  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('id', id)
  if (error) throw error
}

/**
 * Marks every unread notification for the current user as read.
 * Used by the "Mark all read" action in the panel.
 */
export async function markAllNotificationsRead() {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return

  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', user.id)
    .eq('is_read', false)
  if (error) throw error
}
