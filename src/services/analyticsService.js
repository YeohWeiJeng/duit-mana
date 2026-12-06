import { supabase } from '../lib/supabaseClient'

/**
 * analyticsService — read-side data for the Analytics and Dashboard
 * pages. Follows the query patterns proven on the expenses branch
 * (named-constraint embeds for the two transactions→accounts foreign
 * keys — see supabase/FIXES_LOG.md Fix 003) but stays in our own file
 * so the branches never conflict at merge.
 *
 * Write-side (add/edit transaction, account pickers) lives in
 * dashboardService.js.
 */

/**
 * Fetches ALL active transactions with category/account names embedded
 * and flattened for the pages' existing flat lookups:
 *  - category_name / account_name / to_account_name
 *  - account_type (for account icons)
 * Newest first. Amounts stay strings (PostgREST numeric) — pages
 * Number() them.
 */
export async function getTransactions() {
  const { data, error } = await supabase
    .from('transactions')
    .select(
      `id, transaction_type, amount, title, description, items, transaction_date,
       merchant, receipt_url, status, category_id, account_id, to_account_id,
       category:categories ( name ),
       account:accounts!transactions_account_id_fkey ( name, account_type ),
       to_account:accounts!transactions_to_account_id_fkey ( name )`
    )
    .eq('status', 'active')
    .order('transaction_date', { ascending: false })
  if (error) throw error

  return (data ?? []).map((t) => ({
    ...t,
    category_name: t.category?.name ?? null,
    account_name: t.account?.name ?? null,
    account_type: t.account?.account_type ?? null,
    to_account_name: t.to_account?.name ?? null,
  }))
}

/** Raw accounts (rows include opening_balance — pages derive balances). */
export async function getAccountsWithBalances() {
  const { data, error } = await supabase
    .from('accounts')
    .select('*')
    .order('created_at', { ascending: true })
  if (error) throw error
  return data ?? []
}

/**
 * My net balance per group, from the group_member_balances view.
 * Returns one row per membership:
 *   { group_id, group_name, group_status, net_balance }
 * Rows for groups the user is an external/non-user member of can't
 * appear here (the view's user_id is null for those — they simply
 * never show up, which is correct for the current-user perspective).
 */
export async function getMyGroupBalances() {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const { data, error } = await supabase
    .from('group_member_balances')
    .select(
      `member_id, group_id, user_id, display_name, is_external, net_balance,
       group:expense_groups ( id, name, status )`
    )
    .eq('user_id', user.id)
    .order('group_id', { ascending: true })
  if (error) throw error

  return (data ?? [])
    .filter((row) => row.group) // group row deleted but membership lingered
    .map((row) => ({
      member_id: row.member_id,
      group_id: row.group_id,
      group_name: row.group.name,
      group_status: row.group.status,
      net_balance: row.net_balance,
    }))
}
