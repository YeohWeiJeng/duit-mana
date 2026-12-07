import { supabase } from '../lib/supabaseClient'

/**
 * captureService — auto-captured notification drafts (migration 031).
 *
 * Pending drafts arrive from the companion APK via
 * insert_notification_capture (SECURITY DEFINER — rows already scoped
 * to the signed-in user). The web decides each draft:
 *  - confirm → confirm_notification_capture RPC creates the real
 *    transaction (source='auto') and links it to the capture
 *  - reject → reject_notification_capture flips the capture rejected
 *    and strips the sensitive fields
 * No raw notification text is ever stored, so there is nothing to
 * sanitize here — the fields below are the full capture shape.
 */

/**
 * Pending captures, newest first (the review list).
 * Each row: {id, status, source, direction, amount, counterparty, note,
 * captured_at, transaction_id, decided_at}
 */
export async function getPendingCaptures() {
  const { data, error } = await supabase
    .from('notification_captures')
    .select('*')
    .eq('status', 'pending')
    .order('captured_at', { ascending: false })
  if (error) throw error
  return data ?? []
}

/** Pending count — for the Dashboard nudge. */
export async function getPendingCaptureCount() {
  const { count, error } = await supabase
    .from('notification_captures')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'pending')
  if (error) throw error
  return count ?? 0
}

/** Recent decisions (confirmed/rejected), newest first, for history.
 *  Windowed to the last 48 hours so the page never fills with stale
 *  decisions. */
export async function getRecentDecisions(limit = 10) {
  const since = new Date(Date.now() - 48 * 3600 * 1000).toISOString()
  const { data, error } = await supabase
    .from('notification_captures')
    .select('*')
    .in('status', ['confirmed', 'rejected'])
    .gte('decided_at', since)
    .order('decided_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  return data ?? []
}

/**
 * Confirm a pending capture into a real transaction.
 * The transaction fields are user-adjusted on the review page before
 * confirming (account/category/title chosen at confirm time), so they
 * arrive as parameters — same contract as
 * confirm_notification_capture (migration 031; current transactions
 * shape: title required, merchant, no location). Returns the new
 * transaction id.
 */
export async function confirmCapture(captureId, form) {
  const { data, error } = await supabase.rpc('confirm_notification_capture', {
    p_capture_id: captureId,
    p_transaction_type: form.transaction_type,
    p_amount: Number(form.amount),
    // Null (not empty string) for unset pickers — Postgres cannot cast
    // '' to bigint/uuid.
    p_category_id: form.category_id || null,
    p_account_id: form.account_id || null,
    p_to_account_id: form.to_account_id || null,
    p_title: form.title,
    p_description: form.description || null,
    p_merchant: form.merchant || null,
    p_transaction_date: form.transaction_date,
  })
  if (error) throw error
  return data
}

/** Reject a pending capture (flips status, strips sensitive fields). */
export async function rejectCapture(captureId) {
  const { error } = await supabase.rpc('reject_notification_capture', {
    p_capture_id: captureId,
  })
  if (error) throw error
}
