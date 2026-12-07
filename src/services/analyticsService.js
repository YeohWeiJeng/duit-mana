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

