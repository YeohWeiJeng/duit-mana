/**
 * Add/Edit Transaction modal — the create/edit form for personal
 * transactions. Accounts and categories load from Supabase; saving goes
 * through expenseService. Pass `transaction` to edit an existing row.
 */
import { useEffect, useMemo, useState } from 'react'
import Modal from './Modal'
import Button from './Button'
import { getAccounts } from '../../services/accountService'
import {
  addTransaction,
  updateTransaction,
  validateTransaction,
  getCategories,
} from '../../services/expenseService'
import { uploadReceipt } from '../../services/receiptStorage'
import { supabase } from '../../lib/supabaseClient'

const inputClass =
  'w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'

const TYPE_TABS = [
  { value: 'expense', label: 'Expense', active: 'bg-expense text-white' },
  { value: 'income', label: 'Income', active: 'bg-income text-white' },
  { value: 'transfer', label: 'Transfer', active: 'bg-primary text-white' },
]

function nowLocal() {
  const d = new Date()
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 16)
}

function formFrom(initial) {
  return {
    transaction_type: initial?.transaction_type ?? 'expense',
    amount: initial?.amount ?? '',
    category_id: initial?.category_id ?? '',
    account_id: initial?.account_id ?? '',
    to_account_id: initial?.to_account_id ?? '',
    description: initial?.description ?? '',
    date: initial?.date ?? nowLocal(),
    location: initial?.location ?? '',
  }
}

export default function AddTransactionModal({ open, onClose, initial, transaction, onSaved }) {
  const [accounts, setAccounts] = useState([])
  const [categories, setCategories] = useState([])

  // `transaction` (edit) wins over `initial` (OCR prefill). Keyed off the
  // source object so a changed prefill re-seeds the form on next open,
  // and lazy-initialized so a prefill present at mount fills the form.
  const formSeed = transaction ?? initial ?? null
  const [seedKey, setSeedKey] = useState(formSeed)
  const [form, setForm] = useState(() => formFrom(formSeed))
  const [error, setError] = useState('')
  if (formSeed !== seedKey) {
    setSeedKey(formSeed)
    setForm(formFrom(formSeed))
    setError('')
    // Load pickers fresh each open so a newly added account appears
    getAccounts()
      .then(setAccounts)
      .catch(() => setAccounts([]))
    getCategories()
      .then(setCategories)
      .catch(() => setCategories([]))
  }

  useEffect(() => {
    if (!open) return
    setError('')
    getAccounts()
      .then(setAccounts)
      .catch(() => setAccounts([]))
    getCategories()
      .then(setCategories)
      .catch(() => setCategories([]))
  }, [open])

  function setField(key, value) {
    setForm((f) => ({ ...f, [key]: value }))
  }
  const [saving, setSaving] = useState(false)

  const editing = !!transaction
  const relevantCategories = useMemo(
    () => categories.filter((c) => c.transaction_type === form.transaction_type),
    [categories, form.transaction_type]
  )

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')

    const validationError = validateTransaction(form)
    if (validationError) {
      setError(validationError)
      return
    }

    setSaving(true)
    try {
      let saved
      if (editing) {
        saved = await updateTransaction(transaction.id, form)
      } else {
        saved = await addTransaction(form)

        // Receipt image (from the scan flow): upload to Storage, then
        // stamp the path on the transaction. A failed upload shouldn't
        // lose the saved transaction — it just saves without the receipt.
        const receiptFile = initial?.receiptFile ?? null
        if (receiptFile) {
          try {
            const {
              data: { user },
            } = await supabase.auth.getUser()
            const path = await uploadReceipt(receiptFile, user.id)
            await supabase
              .from('transactions')
              .update({ receipt_url: path })
              .eq('id', saved.id)
          } catch {
            /* receipt upload is best-effort */
          }
        }
      }
      onClose()
      setForm(formFrom(null))
      setSeedKey(null)
      onSaved?.(saved)
    } catch (err) {
      setError(err.message ?? 'Could not save the transaction.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit Transaction' : 'Add Transaction'}
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-expense/30 bg-expense/10 px-3 py-2 text-sm text-expense"
          >
            {error}
          </div>
        )}

        {/* Type toggle */}
        <div className="grid grid-cols-3 gap-1 rounded-2xl bg-primary-light/25 p-1">
          {TYPE_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              disabled={editing}
              onClick={() => {
                setField('transaction_type', tab.value)
                setField('category_id', '')
              }}
              className={`rounded-xl px-2 py-2 text-sm font-semibold transition disabled:opacity-50 ${
                form.transaction_type === tab.value
                  ? tab.active
                  : 'text-ink/60 hover:text-ink'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Amount */}
        <div>
          <label htmlFor="tx-amount" className="mb-1 block text-sm font-medium text-ink/80">
            Amount (RM)
          </label>
          <input
            id="tx-amount"
            type="number"
            min="0"
            step="0.01"
            value={form.amount}
            onChange={(e) => setField('amount', e.target.value)}
            placeholder="0.00"
            className={inputClass}
          />
        </div>

        {/* Category — expenses and income only */}
        {form.transaction_type !== 'transfer' && (
          <div>
            <label htmlFor="tx-category" className="mb-1 block text-sm font-medium text-ink/80">
              Category
            </label>
            <select
              id="tx-category"
              value={form.category_id}
              onChange={(e) => setField('category_id', e.target.value)}
              className={inputClass}
            >
              <option value="">Choose a category</option>
              {relevantCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Account pickers — transfer uses from/to */}
        {form.transaction_type === 'transfer' ? (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="tx-from" className="mb-1 block text-sm font-medium text-ink/80">
                From
              </label>
              <select
                id="tx-from"
                value={form.account_id}
                onChange={(e) => setField('account_id', e.target.value)}
                className={inputClass}
              >
                <option value="">From account</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="tx-to" className="mb-1 block text-sm font-medium text-ink/80">
                To
              </label>
              <select
                id="tx-to"
                value={form.to_account_id}
                onChange={(e) => setField('to_account_id', e.target.value)}
                className={inputClass}
              >
                <option value="">To account</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : (
          <div>
            <label htmlFor="tx-account" className="mb-1 block text-sm font-medium text-ink/80">
              Account
            </label>
            <select
              id="tx-account"
              value={form.account_id}
              onChange={(e) => setField('account_id', e.target.value)}
              className={inputClass}
            >
              <option value="">Choose an account</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Description */}
        <div>
          <label htmlFor="tx-description" className="mb-1 block text-sm font-medium text-ink/80">
            Description
          </label>
          <input
            id="tx-description"
            type="text"
            value={form.description}
            onChange={(e) => setField('description', e.target.value)}
            placeholder="e.g. Lunch at mamak"
            className={inputClass}
          />
        </div>

        {/* Date & time */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="tx-date" className="mb-1 block text-sm font-medium text-ink/80">
              Date & time
            </label>
            <input
              id="tx-date"
              type="datetime-local"
              value={form.date}
              onChange={(e) => setField('date', e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="tx-location" className="mb-1 block text-sm font-medium text-ink/80">
              Location (optional)
            </label>
            <input
              id="tx-location"
              type="text"
              value={form.location}
              onChange={(e) => setField('location', e.target.value)}
              placeholder="e.g. KK Mart"
              className={inputClass}
            />
          </div>
        </div>

        {/* Receipt upload — deferred to the OCR stage */}
        {!editing && (
          <div>
            <label className="mb-1 block text-sm font-medium text-ink/80" htmlFor="tx-receipt">
              Receipt (optional)
            </label>
            <input
              id="tx-receipt"
              type="file"
              accept="image/*"
              disabled
              title="Receipt upload arrives with the OCR stage"
              className="w-full rounded-xl border border-dashed border-primary-light bg-primary-light/10 px-4 py-2.5 text-sm text-ink/40 file:mr-3 file:rounded-lg file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-white"
            />
          </div>
        )}

        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" className="flex-1" disabled={saving}>
            {saving ? 'Saving…' : editing ? 'Save Changes' : 'Save Transaction'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
