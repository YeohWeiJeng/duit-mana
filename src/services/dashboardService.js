import { supabase } from '../lib/supabaseClient'

/**
 * dashboardService — write-side helpers used by the Dashboard's
 * Add Transaction modal. Logic mirrors expenseService on the expenses
 * branch (same DB contract, same validation rules) but lives in our
 * own file so the analytics-dashboard branch never conflicts with the
 * expenses branch at merge time.
 *
 * Read-side aggregation lives in analyticsService.js.
 */

/** Global categories for the transaction form pickers. */
export async function getCategories() {
  const { data, error } = await supabase
    .from('categories')
    .select('id, name, transaction_type')
    .order('id', { ascending: true })
  if (error) throw error
  return data
}

/** Accounts for the transaction form pickers (read via analyticsService
 *  would drag chart concerns into a form; a small direct read is fine). */
export async function getAccounts() {
  const { data, error } = await supabase
    .from('accounts')
    .select('id, name, account_type')
    .order('created_at', { ascending: true })
  if (error) throw error
  return data
}

/**
 * Validates the form payload shape before insert. Returns an error
 * message string or null. Mirrors the DB CHECK
 * (transaction_shape_check): transfers have a different destination
 * account and no category; expense/income have a category and no
 * destination.
 */
export function validateTransaction({ transaction_type, amount, category_id, account_id, to_account_id }) {
  const value = Number(amount)
  if (!amount || Number.isNaN(value) || value <= 0) {
    return 'Please enter a valid amount.'
  }
  if (!account_id) return 'Please pick an account.'
  if (transaction_type === 'transfer') {
    if (!to_account_id) return 'Please pick the account to transfer to.'
    if (to_account_id === account_id) {
      return 'Transfer destination must be a different account.'
    }
  } else if (!category_id) {
    return 'Please pick a category.'
  }
  return null
}

/** Shapes a form state object into a DB-ready row. */
export function toTransactionRow(form) {
  return {
    transaction_type: form.transaction_type,
    amount: Number(form.amount).toFixed(2),
    category_id:
      form.transaction_type === 'transfer' ? null : Number(form.category_id),
    account_id: form.account_id,
    to_account_id:
      form.transaction_type === 'transfer' ? form.to_account_id : null,
    title: (form.title ?? '').trim(),
    description: (form.description ?? '').trim() || null,
    transaction_date: new Date(form.date).toISOString(),
    merchant: (form.merchant ?? '').trim() || null,
    items: (form.items ?? [])
      .filter((i) => (i.name ?? '').trim() && Number(i.price) > 0)
      .map((i) => ({
        name: i.name.trim().slice(0, 120),
        price: Number(Number(i.price).toFixed(2)),
      })),
  }
}

export async function addTransaction(form) {
  const row = toTransactionRow(form)
  // RLS checks user_id = auth.uid() on the inserted row, so the column
  // must be set explicitly on writes.
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const { data, error } = await supabase
    .from('transactions')
    .insert({ ...row, user_id: user.id })
    .select()
    .single()
  if (error) throw error
  return data
}

/** Edit an existing transaction (Dashboard reuses the modal for edits). */
export async function updateTransaction(id, form) {
  const row = toTransactionRow(form)
  const { data, error } = await supabase
    .from('transactions')
    .update(row)
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return data
}

/**
 * Computes each account's current balance from opening balance plus the
 * given ACTIVE transactions. Transfers move money between accounts
 * without touching the total.
 *
 * Follows the formula documented in accountService on the expenses
 * branch so both modules always agree on balance math.
 */
export function computeBalances(accounts, transactions) {
  const balances = {}
  for (const a of accounts) balances[a.id] = Number(a.opening_balance)
  for (const t of transactions) {
    const amount = Number(t.amount)
    if (t.transaction_type === 'expense') balances[t.account_id] -= amount
    else if (t.transaction_type === 'income') balances[t.account_id] += amount
    else if (t.transaction_type === 'transfer') {
      balances[t.account_id] -= amount
      if (t.to_account_id) balances[t.to_account_id] += amount
    }
  }
  return balances
}
