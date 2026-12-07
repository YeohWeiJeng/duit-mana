/**
 * Add/Edit Transaction modal — the create/edit form for personal
 * transactions. Accounts and categories load from Supabase; saving goes
 * through expenseService. Pass `transaction` to edit an existing row.
 */
import { useEffect, useMemo, useState } from 'react'
import Modal from './Modal'
import Button from './Button'
import { X } from 'lucide-react'
import { getAccounts } from '../../services/accountService'
import {
  addTransaction,
  updateTransaction,
  validateTransaction,
  getCategories,
  addCategory,
  resolveTax,
} from '../../services/expenseService'
import {
  addTransactionPhoto,
  getTransactionPhotos,
  getTransactionPhotoUrl,
  deleteTransactionPhoto,
} from '../../services/transactionPhotoService'
import { supabase } from '../../lib/supabaseClient'
import { useAuth } from '../../contexts/AuthContext'
import { getPreferences } from '../../services/profileService'
import SuggestionInput from './SuggestionInput'
import {
  suggestTitles,
  suggestMerchants,
  suggestItems,
  clearSuggestionHistory,
} from '../../services/suggestionService'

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

/** ISO timestamp (or datetime-local string) → datetime-local input value,
    shifted to the browser's timezone so the displayed time matches what
    was originally saved. */
function toLocalInput(value) {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return nowLocal()
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 16)
}

function formFrom(initial) {
  // Editing passes a DB row (transaction_date) while the OCR prefill
  // passes a form-shaped object (date) — accept both, and keep the
  // transaction's original date/time unless the user changes it.
  const rawDate = initial?.date ?? initial?.transaction_date ?? null
  const date = rawDate ? toLocalInput(rawDate) : nowLocal()
  return {
    transaction_type: initial?.transaction_type ?? 'expense',
    amount: initial?.amount ?? '',
    category_id: initial?.category_id ?? '',
    account_id: initial?.account_id ?? '',
    to_account_id: initial?.to_account_id ?? '',
    title: initial?.title ?? initial?.description ?? '',
    description: initial?.description ?? '',
    date,
    merchant: initial?.merchant ?? '',
    // Tax: expenses only. `tax_mode` picks the input style — 'pct' types a
    // rate (16 = 16%), 'rm' types the exact RM tax. Defaults empty = no tax.
    tax_mode: initial?.tax_rate_pct != null || !initial?.tax_amount ? 'pct' : 'rm',
    tax_rate_pct: initial?.tax_rate_pct ?? '',
    tax_amount: initial?.tax_amount ?? '',
    items: (initial?.items ?? []).map((i) => ({
      name: i.name ?? '',
      price: i.price ?? '',
    })),
  }
}

export default function AddTransactionModal({
  open,
  onClose,
  initial,
  transaction,
  onSaved,
  onSubmitOverride, // captures flow: page runs its own save RPC
}) {
  const { profile } = useAuth()
  const [accounts, setAccounts] = useState([])
  const [categories, setCategories] = useState([])

  // `transaction` (edit) wins over `initial` (OCR prefill). Keyed off the
  // source object so a changed prefill re-seeds the form on next open,
  // and lazy-initialized so a prefill present at mount fills the form.
  const formSeed = transaction ?? initial ?? null
  const [seedKey, setSeedKey] = useState(formSeed)
  const [form, setForm] = useState(() => formFrom(formSeed))
  const [error, setError] = useState('')
  const [newCatName, setNewCatName] = useState('')
  const [addingCat, setAddingCat] = useState(false)

  // Photo state (multi):
  //  - newPhotos: [{file, previewUrl}] picked this session (add mode or
  //    added in edit mode)
  //  - existingPhotos: [{id, storage_path, url}] saved photos (edit mode)
  const [newPhotos, setNewPhotos] = useState([])
  const [existingPhotos, setExistingPhotos] = useState([])

  // Load saved photos when the seed (edit target) changes
  useEffect(() => {
    if (!formSeed?.id) {
      Promise.resolve().then(() => setExistingPhotos([]))
      return
    }
    let cancelled = false
    getTransactionPhotos(formSeed.id).then(async (rows) => {
      if (cancelled) return
      const withUrls = await Promise.all(
        rows.map(async (r) => ({
          ...r,
          url: await getTransactionPhotoUrl(r.storage_path),
        }))
      )
      if (!cancelled) setExistingPhotos(withUrls)
    })
    return () => {
      cancelled = true
    }
  }, [formSeed?.id])

  if (formSeed !== seedKey) {
    setSeedKey(formSeed)
    setForm(formFrom(formSeed))
    setError('')
    setNewPhotos([])
    setExistingPhotos([])
    // Load pickers fresh each open so a newly added account appears
    getAccounts()
      .then((rows) => {
        setAccounts(rows)
        // Same default-account pre-select for the seed-change re-open path
        if (!formSeed && !form.account_id) {
          const defaultId = getPreferences(profile).default_account_id
          if (defaultId && rows.some((a) => String(a.id) === String(defaultId))) {
            setForm((f) => (f.account_id ? f : { ...f, account_id: String(defaultId) }))
          }
        }
      })
      .catch(() => setAccounts([]))
    getCategories()
      .then(setCategories)
      .catch(() => setCategories([]))
  }

  useEffect(() => {
    if (!open) return
    getAccounts()
      .then((rows) => {
        setAccounts(rows)
        // Creating a new transaction (not editing, no OCR prefill):
        // pre-select the user's default account if it still exists.
        if (!formSeed && !form.account_id) {
          const defaultId = getPreferences(profile).default_account_id
          if (defaultId && rows.some((a) => String(a.id) === String(defaultId))) {
            setForm((f) => (f.account_id ? f : { ...f, account_id: String(defaultId) }))
          }
        }
      })
      .catch(() => setAccounts([]))
    getCategories()
      .then(setCategories)
      .catch(() => setCategories([]))
    // The default-account pre-select intentionally reads the current form
    // and profile at load time; re-running it on every keystroke would
    // fight the user's manual selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // Clear validation errors when the modal closes (also re-seed paths)
  function handleClose() {
    setError('')
    onClose?.()
  }

  function setField(key, value) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  // Inline custom-category creation: inserts via the service, selects it
  async function handleAddCategory() {
    if (!newCatName.trim()) return
    setAddingCat(true)
    try {
      const created = await addCategory({
        name: newCatName,
        transaction_type: form.transaction_type,
      })
      setCategories((prev) => [...prev, created])
      setField('category_id', String(created.id))
      setNewCatName('')
    } catch (err) {
      setError(
        err.message?.includes('duplicate')
          ? 'You already have a category with that name.'
          : err.message ?? 'Could not create the category.'
      )
    } finally {
      setAddingCat(false)
    }
  }
  const [saving, setSaving] = useState(false)

  const editing = !!transaction

  // Multi-photo handlers
  function handlePhotosChange(e) {
    const files = Array.from(e.target.files ?? [])
    if (files.length === 0) return
    setNewPhotos((prev) => [
      ...prev,
      ...files.map((f) => ({ file: f, previewUrl: URL.createObjectURL(f) })),
    ])
    e.target.value = '' // allow re-adding the same file later
  }

  function removeNewPhoto(idx) {
    setNewPhotos((prev) => prev.filter((_, i) => i !== idx))
  }

  async function removeExistingPhoto(photo) {
    setError('')
    try {
      await deleteTransactionPhoto(photo.id)
      setExistingPhotos((prev) => prev.filter((p) => p.id !== photo.id))
    } catch (err) {
      setError(err.message ?? 'Could not delete the photo.')
    }
  }

  const relevantCategories = useMemo(
    () => categories.filter((c) => c.transaction_type === form.transaction_type),
    [categories, form.transaction_type]
  )

  // Auto-sum helpers for the items list. Only valid items count; sums are
  // rounded to 2 decimals so float noise never leaks into the total.
  const validItems = (form.items ?? []).filter(
    (i) => (i.name ?? '').trim() && Number(i.price) > 0
  )
  const hasValidItems = validItems.length > 0
  const itemsSum =
    Math.round(
      validItems.reduce((sum, i) => sum + Number(i.price), 0) * 100
    ) / 100
  const amountMatchesSum =
    hasValidItems &&
    form.amount !== '' &&
    Math.abs(Number(form.amount) - itemsSum) < 0.005

  // Tax resolution mirrors resolveTax in expenseService so the live
  // preview shows exactly what will be saved.
  const taxInfo =
    form.transaction_type === 'expense' ? resolveTax(form) : { taxRate: null, taxAmount: null }
  const hasTax = taxInfo.taxAmount != null
  const subtotal = Number(form.amount) || 0
  const finalTotal = hasTax
    ? Math.round((subtotal + taxInfo.taxAmount) * 100) / 100
    : subtotal

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')

    const validationError = validateTransaction(form)
    if (validationError) {
      setError(validationError)
      return
    }

    // Capture-confirm flow: the CAPTURES page owns the save (it runs
    // confirm_notification_capture, which creates the transaction AND
    // links the capture server-side). Without this hook the modal
    // would insert a row directly, double-creating the transaction.
    if (onSubmitOverride) {
      setSaving(true)
      try {
        await onSubmitOverride(form)
        handleClose()
        setForm(formFrom(null))
      } catch (err) {
        setError(err.message ?? 'Could not save.')
      } finally {
        setSaving(false)
      }
      return
    }

    setSaving(true)
    try {
      let saved
      if (editing) {
        saved = await updateTransaction(transaction.id, form)
      } else {
        saved = await addTransaction(form)
      }

      // Photos: upload each newly picked photo (both modes). Existing
      // photos added/removed use the dedicated handlers directly. The
      // OCR scan flow's receipt file also lands as a transaction photo.
      const {
        data: { user },
      } = await supabase.auth.getUser()

      const uploads = [...newPhotos.map((p) => p.file)]
      if (!editing && initial?.receiptFile) {
        uploads.push(initial.receiptFile)
      }
      for (const file of uploads) {
        try {
          await addTransactionPhoto(saved.id, file, user.id)
        } catch {
          /* photo upload is best-effort */
        }
      }

      handleClose()
      setForm(formFrom(null))
      setSeedKey(null)
      clearSuggestionHistory() // suggestions include the just-saved tx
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
      onClose={handleClose}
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
            {form.transaction_type === 'income' ? 'Amount received (RM)' : 'Amount (RM)'}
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
          {/* Auto-sum: when items are listed, one tap fills the total
              with their sum (rounded to 2 decimals to avoid float noise). */}
          {hasValidItems && (
            <div className="mt-1 flex items-center justify-between text-xs">
              <span className="text-ink/50">
                Items add up to{' '}
                <span className="font-semibold text-ink/70">
                  RM {itemsSum.toFixed(2)}
                </span>
                {amountMatchesSum && <span> ✓ matches the amount</span>}
              </span>
              {!amountMatchesSum && (
                <button
                  type="button"
                  onClick={() => setField('amount', itemsSum.toFixed(2))}
                  className="font-semibold text-primary underline hover:text-primary/80"
                >
                  Use as total
                </button>
              )}
            </div>
          )}
        </div>

        {/* Tax — expenses only. Empty by default = no tax. The user types
            either a rate (%) or an exact RM amount and the final total is
            computed live; the saved amount becomes subtotal + tax. */}
        {form.transaction_type === 'expense' && (
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor="tx-tax" className="text-sm font-medium text-ink/80">
                Tax <span className="font-normal text-ink/50">(optional)</span>
              </label>
              {/* % / RM toggle — defaults to % mode */}
              <div className="flex rounded-lg bg-primary-light/25 p-0.5 text-xs font-semibold">
                {[
                  { value: 'pct', label: '%' },
                  { value: 'rm', label: 'RM' },
                ].map((mode) => (
                  <button
                    key={mode.value}
                    type="button"
                    aria-label={`Tax input mode: ${mode.label}`}
                    aria-pressed={form.tax_mode === mode.value}
                    onClick={() => {
                      // Clear the other mode's value on switch
                      setForm((f) => ({
                        ...f,
                        tax_mode: mode.value,
                        tax_rate_pct: mode.value === 'pct' ? f.tax_rate_pct : '',
                        tax_amount: mode.value === 'rm' ? f.tax_amount : '',
                      }))
                    }}
                    className={`rounded-md px-2.5 py-1 transition ${
                      form.tax_mode === mode.value
                        ? 'bg-white text-ink shadow-sm'
                        : 'text-ink/50 hover:text-ink'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>
            {form.tax_mode === 'pct' ? (
              <input
                id="tx-tax"
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={form.tax_rate_pct}
                onChange={(e) => setField('tax_rate_pct', e.target.value)}
                placeholder="e.g. 16 for 16% SST"
                className={inputClass}
              />
            ) : (
              <input
                id="tx-tax"
                type="number"
                min="0"
                step="0.01"
                value={form.tax_amount}
                onChange={(e) => setField('tax_amount', e.target.value)}
                placeholder="Tax amount in RM"
                className={inputClass}
              />
            )}
            {hasTax && (
              <p className="mt-1 text-xs text-ink/50" aria-label="Final total with tax">
                Subtotal RM {subtotal.toFixed(2)} + tax RM{' '}
                {taxInfo.taxAmount.toFixed(2)}
                {taxInfo.taxRate != null && ` (${taxInfo.taxRate}%)`} ={' '}
                <span className="font-semibold text-ink/70">
                  RM {finalTotal.toFixed(2)} final
                </span>
              </p>
            )}
          </div>
        )}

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
                  {c.user_id ? `${c.name} (custom)` : c.name}
                </option>
              ))}
            </select>
            {addingCat ? (
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleAddCategory()
                    }
                  }}
                  aria-label="New category name"
                  placeholder={`New ${form.transaction_type} category`}
                  className={`${inputClass} min-w-0 flex-1 !py-1.5 text-xs`}
                  autoFocus
                />
                <button
                  type="button"
                  onClick={handleAddCategory}
                  disabled={!newCatName.trim()}
                  className="shrink-0 rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-primary/90 disabled:opacity-50"
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddingCat(false)
                    setNewCatName('')
                  }}
                  className="shrink-0 rounded-lg p-1.5 text-ink/40 hover:text-ink"
                  aria-label="Cancel new category"
                >
                  ×
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAddingCat(true)}
                className="mt-1 text-xs font-semibold text-primary hover:underline"
              >
                + New category
              </button>
            )}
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

        {/* Title — required short label, with frequency-ranked
            suggestions from the user's past transaction titles */}
        <div>
          <label htmlFor="tx-title" className="mb-1 block text-sm font-medium text-ink/80">
            Title
          </label>
          <SuggestionInput
            id="tx-title"
            ariaLabel="Title"
            value={form.title}
            onChange={(v) => setField('title', v)}
            fetchSuggestions={suggestTitles}
            placeholder={
              form.transaction_type === 'income'
                ? 'e.g. Monthly allowance'
                : form.transaction_type === 'transfer'
                  ? 'e.g. Top up eWallet'
                  : 'e.g. Lunch at mamak'
            }
          />
        </div>

        {/* Description — optional comment */}
        <div>
          <label htmlFor="tx-description" className="mb-1 block text-sm font-medium text-ink/80">
            Description <span className="text-xs font-normal text-ink/50">(optional)</span>
          </label>
          <input
            id="tx-description"
            type="text"
            value={form.description}
            onChange={(e) => setField('description', e.target.value)}
            placeholder={
              form.transaction_type === 'income'
                ? 'e.g. from my weekend tuition class'
                : form.transaction_type === 'transfer'
                  ? "e.g. keep for next week's food"
                  : 'e.g. treated Ali for his birthday'
            }
            className={inputClass}
          />
          <p className="mt-1 text-xs text-ink/50">
            Any extra note you want to remember about it.
          </p>
        </div>

        {/* Items — what exactly was bought (expenses only) */}
        {form.transaction_type === 'expense' && (
          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="block text-sm font-medium text-ink/80">
                Items <span className="text-xs font-normal text-ink/50">(optional)</span>
              </span>
              <button
                type="button"
                onClick={() =>
                  setForm((f) => ({
                    ...f,
                    items: [...f.items, { name: '', price: '' }],
                  }))
                }
                className="rounded-full border border-primary-light px-2.5 py-0.5 text-xs font-semibold text-primary transition hover:bg-primary-light/30"
              >
                + Add item
              </button>
            </div>
            {form.items.length === 0 ? (
              <p className="rounded-xl bg-primary-light/10 px-3 py-2 text-xs text-ink/50">
                No items listed — add what you bought if you want the
                receipt-level detail.
              </p>
            ) : (
              <ul className="space-y-2">
                {form.items.map((item, idx) => (
                  <li key={idx} className="flex items-center gap-2">
                    <SuggestionInput
                      id={`tx-item-name-${idx}`}
                      ariaLabel={`Item ${idx + 1} name`}
                      value={item.name}
                      onChange={(v) =>
                        setForm((f) => {
                          const items = [...f.items]
                          items[idx] = { ...items[idx], name: v }
                          return { ...f, items }
                        })
                      }
                      // Picking a past item also fills its usual price
                      onPick={(entry) => {
                        if (entry.price != null) {
                          setForm((f) => {
                            const items = [...f.items]
                            items[idx] = { ...items[idx], price: entry.price.toFixed(2) }
                            return { ...f, items }
                          })
                        }
                      }}
                      fetchSuggestions={suggestItems}
                      placeholder="Item name"
                      inputClassName={`${inputClass} w-auto! min-w-0 flex-1`}
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={item.price}
                      aria-label={`Item ${idx + 1} price (RM)`}
                      placeholder="0.00"
                      onChange={(e) =>
                        setForm((f) => {
                          const items = [...f.items]
                          items[idx] = { ...items[idx], price: e.target.value }
                          return { ...f, items }
                        })
                      }
                      className={`${inputClass} w-24! shrink-0`}
                    />
                    <button
                      type="button"
                      aria-label={`Remove item ${idx + 1}`}
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          items: f.items.filter((_, i) => i !== idx),
                        }))
                      }
                      className="shrink-0 rounded-lg p-1.5 text-ink/40 transition hover:bg-expense/10 hover:text-expense"
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Date & time */}
        {/* Date & time — merchant sits alongside for expenses only.
            Income/transfer have no merchant or receipt. */}
        <div className={form.transaction_type === 'expense' ? 'grid grid-cols-1 gap-3 sm:grid-cols-2' : ''}>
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
          {form.transaction_type === 'expense' && (
            <div>
              <label htmlFor="tx-merchant" className="mb-1 block text-sm font-medium text-ink/80">
                Merchant (optional)
              </label>
              <SuggestionInput
                id="tx-merchant"
                ariaLabel="Merchant"
                value={form.merchant}
                onChange={(v) => setField('merchant', v)}
                fetchSuggestions={suggestMerchants}
                placeholder="Where you spent, e.g. KK Mart"
              />
            </div>
          )}
        </div>

        {/* Photos — attach any number of snapshots/receipt photos (expenses only) */}
        {form.transaction_type === 'expense' && (
          <div>
            <label className="mb-1 block text-sm font-medium text-ink/80" htmlFor="tx-photo">
              Photos (optional)
            </label>
            {(existingPhotos.length > 0 || newPhotos.length > 0) && (
              <div className="mb-2 flex flex-wrap gap-2">
                {/* Saved photos (edit mode) */}
                {existingPhotos.map((p) => (
                  <div key={p.id} className="relative">
                    <img
                      src={p.url}
                      alt="Attached expense photo"
                      className="h-20 w-20 rounded-xl border border-primary-light object-cover"
                    />
                    <button
                      type="button"
                      aria-label="Remove saved photo"
                      onClick={() => removeExistingPhoto(p)}
                      className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-ink/70 text-white transition hover:bg-expense"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
                {/* Newly picked photos (not yet saved) */}
                {newPhotos.map((p, idx) => (
                  <div key={p.previewUrl} className="relative">
                    <img
                      src={p.previewUrl}
                      alt="New expense photo"
                      className="h-20 w-20 rounded-xl border border-accent/60 object-cover"
                    />
                    <button
                      type="button"
                      aria-label={`Remove new photo ${idx + 1}`}
                      onClick={() => removeNewPhoto(idx)}
                      className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-ink/70 text-white transition hover:bg-expense"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <input
              id="tx-photo"
              type="file"
              accept="image/*"
              multiple
              onChange={handlePhotosChange}
              className="w-full rounded-xl border border-dashed border-primary-light bg-primary-light/10 px-4 py-2.5 text-sm text-ink/60 file:mr-3 file:rounded-lg file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-white"
            />
            <p className="mt-1 text-xs text-ink/50">
              Stored privately — only you can view them. Click a photo's × to remove it.
            </p>
          </div>
        )}

        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={handleClose}>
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
