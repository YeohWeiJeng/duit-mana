import { supabase } from '../lib/supabaseClient'

/**
 * expenseService — Supabase CRUD for personal transactions.
 * The user_id column is NOT sent from the client: RLS + the auth session
 * scope every row to the logged-in user automatically.
 */

/**
 * Fetches transactions joined with category and account names, newest
 * first. `filters` (all optional): { type, categoryId, from, to, search }.
 */
export async function getTransactions(filters = {}) {
  // Two FKs point from transactions to accounts (account_id and
  // to_account_id), so each join must name its constraint explicitly
  // or PostgREST rejects the embed as ambiguous.
  let query = supabase
    .from('transactions')
    .select(
      `id, transaction_type, amount, title, description, items, transaction_date,
       merchant, receipt_url, status, category_id, account_id, to_account_id,
       categories ( id, name, icon ),
       account:accounts!transactions_account_id_fkey ( id, name, account_type ),
       to_account:accounts!transactions_to_account_id_fkey ( id, name )`
    )
    .eq('status', 'active')
    .order('transaction_date', { ascending: false })

  if (filters.type && filters.type !== 'all') {
    query = query.eq('transaction_type', filters.type)
  }
  if (filters.categoryId) {
    query = query.eq('category_id', filters.categoryId)
  }
  if (filters.from) {
    query = query.gte('transaction_date', filters.from)
  }
  if (filters.to) {
    query = query.lte('transaction_date', filters.to)
  }

  const { data, error } = await query
  if (error) throw error

  const rows = data ?? []
  const search = filters.search?.trim().toLowerCase()
  if (!search) return rows
  return rows.filter(
    (t) =>
      (t.title ?? '').toLowerCase().includes(search) ||
      (t.description ?? '').toLowerCase().includes(search) ||
      (t.merchant ?? '').toLowerCase().includes(search)
  )
}

/**
 * Categories for the transaction form pickers: global defaults plus the
 * user's own custom categories (migration 023). Custom ones carry
 * user_id; globals are null.
 */
export async function getCategories() {
  const { data, error } = await supabase
    .from('categories')
    .select('id, name, icon, transaction_type, user_id')
    .order('id', { ascending: true })
  if (error) throw error
  return data
}

/**
 * Creates a custom category for the current user. Duplicate names (same
 * user, same type) are rejected by the DB's unique index — surfaces as
 * an error to the caller.
 */
export async function addCategory({ name, transaction_type, icon = null }) {
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const { data, error } = await supabase
    .from('categories')
    .insert({
      user_id: user.id,
      name: name.trim().slice(0, 60),
      transaction_type,
      icon,
    })
    .select('id, name, icon, transaction_type, user_id')
    .single()
  if (error) throw error
  return data
}

/** Deletes the user's own custom category. Globals are protected by RLS. */
export async function deleteCategory(categoryId) {
  const { error } = await supabase
    .from('categories')
    .delete()
    .eq('id', categoryId)
  if (error) throw error
}

/** Renames the user's own custom category. */
export async function renameCategory(categoryId, name) {
  const { data, error } = await supabase
    .from('categories')
    .update({ name: name.trim().slice(0, 60) })
    .eq('id', categoryId)
    .select('id, name, icon, transaction_type, user_id')
    .single()
  if (error) throw error
  return data
}

/**
 * Validates the form payload shape before insert/update. Returns an error
 * message string or null. Mirrors the DB CHECK (transaction_shape_check):
 * transfers have a different destination account and no category;
 * expense/income have a category and no destination.
 */
export function validateTransaction({ transaction_type, amount, category_id, account_id, to_account_id, title }) {
  const value = Number(amount)
  if (!amount || Number.isNaN(value) || value <= 0) {
    return 'Please enter a valid amount.'
  }
  if (!(title ?? '').trim()) {
    return 'Please enter a title.'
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

/** Shapes a form state object into a DB-ready row. Transfers never carry
    a category, destination-less fields, merchant, receipt or items.
    `title` is required; `description` is the optional user comment. */
export function toTransactionRow(form) {
  const isTransfer = form.transaction_type === 'transfer'
  return {
    transaction_type: form.transaction_type,
    amount: Number(form.amount).toFixed(2),
    category_id: isTransfer ? null : Number(form.category_id),
    account_id: form.account_id,
    to_account_id: isTransfer ? form.to_account_id : null,
    title: (form.title ?? '').trim(),
    description: (form.description ?? '').trim() || null,
    transaction_date: new Date(form.date).toISOString(),
    merchant: isTransfer ? null : (form.merchant ?? '').trim() || null,
    items: isTransfer
      ? []
      : (form.items ?? [])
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
 * Soft delete: money records are voided, never removed (audit trail).
 */
export async function voidTransaction(id) {
  const { error } = await supabase
    .from('transactions')
    .update({ status: 'voided' })
    .eq('id', id)
  if (error) throw error
}
