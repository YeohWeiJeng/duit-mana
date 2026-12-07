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
       tax_rate_pct, tax_amount,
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
export function validateTransaction({ transaction_type, amount, category_id, account_id, to_account_id, title, tax_mode, tax_rate_pct, tax_amount }) {
  const value = Number(amount)
  if (!amount || Number.isNaN(value) || value <= 0) {
    return 'Please enter a valid amount.'
  }
  if (transaction_type === 'expense' && tax_mode === 'pct' && tax_rate_pct !== '' && tax_rate_pct != null) {
    const rate = Number(tax_rate_pct)
    if (Number.isNaN(rate) || rate <= 0 || rate > 100) {
      return 'Please enter a valid tax rate (0–100%).'
    }
  }
  if (transaction_type === 'expense' && tax_mode === 'rm' && tax_amount !== '' && tax_amount != null) {
    const tax = Number(tax_amount)
    if (Number.isNaN(tax) || tax < 0) {
      return 'Please enter a valid tax amount.'
    }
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

/** Resolves the form's tax input into { taxRate, taxAmount } (nulls when
    none/invalid). Expenses only — income and transfers never carry tax. */
export function resolveTax(form) {
  if (form.transaction_type !== 'expense') return { taxRate: null, taxAmount: null }
  if (form.tax_mode === 'pct') {
    const rate = Number(form.tax_rate_pct)
    const subtotal = Number(form.amount)
    if (!form.tax_rate_pct || Number.isNaN(rate) || rate <= 0 || Number.isNaN(subtotal)) {
      return { taxRate: null, taxAmount: null }
    }
    return {
      taxRate: rate,
      taxAmount: Math.round(subtotal * (rate / 100) * 100) / 100,
    }
  }
  const tax = Number(form.tax_amount)
  if (!form.tax_amount || Number.isNaN(tax) || tax <= 0) {
    return { taxRate: null, taxAmount: null }
  }
  return { taxRate: null, taxAmount: Math.round(tax * 100) / 100 }
}

/** Shapes a form state object into a DB-ready row. Transfers never carry
    a category, destination-less fields, merchant, receipt or items.
    `title` is required; `description` is the optional user comment.
    On expenses with tax, `amount` becomes the FINAL amount (subtotal +
    tax) so account balances and dashboard totals reflect what was paid;
    the pre-tax subtotal is recoverable as amount - tax_amount. */
export function toTransactionRow(form) {
  const isTransfer = form.transaction_type === 'transfer'
  const { taxRate, taxAmount } = resolveTax(form)
  const subtotal = Number(form.amount) || 0
  const finalAmount = taxAmount != null ? subtotal + taxAmount : subtotal
  return {
    transaction_type: form.transaction_type,
    amount: finalAmount.toFixed(2),
    tax_rate_pct: taxRate,
    tax_amount: taxAmount,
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
