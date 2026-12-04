import { supabase } from '../lib/supabaseClient'

/**
 * accountService — Supabase CRUD for the user's financial accounts.
 * Replaces data/mock/accountStore.js in the backend phase.
 * Balance math: current balance = opening_balance − expenses − transfers out
 *                                            + income + transfers in
 * computed over ACTIVE transactions only.
 */

export async function getAccounts() {
  const { data, error } = await supabase
    .from('accounts')
    .select('*')
    .order('created_at', { ascending: true })
  if (error) throw error
  return data
}

export async function addAccount({ name, account_type, opening_balance = 0 }) {
  // RLS checks user_id = auth.uid() on the row being inserted, so the
  // column must be set explicitly on writes (reads are scoped server-side).
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const { data, error } = await supabase
    .from('accounts')
    .insert({ user_id: user.id, name, account_type, opening_balance })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function updateAccount(accountId, { name, account_type, opening_balance }) {
  const patch = {}
  if (name !== undefined) patch.name = name
  if (account_type !== undefined) patch.account_type = account_type
  if (opening_balance !== undefined) patch.opening_balance = opening_balance
  const { data, error } = await supabase
    .from('accounts')
    .update(patch)
    .eq('id', accountId)
    .select()
    .single()
  if (error) throw error
  return data
}

export async function deleteAccount(accountId) {
  const { error } = await supabase
    .from('accounts')
    .delete()
    .eq('id', accountId)
  if (error) throw error
}

/**
 * Computes each account's current balance from opening balance plus the
 * given transactions (already filtered to status 'active'). Transfers
 * move money between accounts without touching totals.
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
