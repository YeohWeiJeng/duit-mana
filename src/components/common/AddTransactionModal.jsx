/**
 * Add Transaction modal — the create/edit form for personal transactions.
 * UI-only for now: on submit it logs the payload; the backend phase will
 * replace that with a Supabase insert.
 */
import { useState } from 'react'
import Modal from './Modal'
import Button from './Button'
import accounts from '../../data/mock/accounts.json'
import categories from '../../data/mock/categories.json'

const inputClass =
  'w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'

const TYPE_TABS = [
  { value: 'expense', label: 'Expense', active: 'bg-expense text-white' },
  { value: 'income', label: 'Income', active: 'bg-income text-white' },
  { value: 'transfer', label: 'Transfer', active: 'bg-primary text-white' },
]

/**
 * `initial` (optional) pre-fills the form — used by the receipt scan flow,
 * which passes the extracted receipt fields via router state.
 */
export default function AddTransactionModal({ open, onClose, initial }) {
  const [type, setType] = useState(initial?.transaction_type ?? 'expense')
  const [amount, setAmount] = useState(initial?.amount ?? '')
  const [categoryId, setCategoryId] = useState(initial?.category_id ?? '')
  const [accountId, setAccountId] = useState(initial?.account_id ?? '')
  const [toAccountId, setToAccountId] = useState(initial?.to_account_id ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [date, setDate] = useState(
    () => initial?.date ?? new Date().toISOString().slice(0, 16)
  )
  const [location, setLocation] = useState(initial?.location ?? '')
  const [error, setError] = useState('')

  const relevantCategories = categories.filter(
    (c) => c.transaction_type === type
  )

  function reset() {
    setType(initial?.transaction_type ?? 'expense')
    setAmount(initial?.amount ?? '')
    setCategoryId(initial?.category_id ?? '')
    setAccountId(initial?.account_id ?? '')
    setToAccountId(initial?.to_account_id ?? '')
    setDescription(initial?.description ?? '')
    setDate(initial?.date ?? new Date().toISOString().slice(0, 16))
    setLocation(initial?.location ?? '')
    setError('')
  }

  function handleSubmit(e) {
    e.preventDefault()
    setError('')

    const amountNumber = Number(amount)
    if (!amount || Number.isNaN(amountNumber) || amountNumber <= 0) {
      setError('Please enter a valid amount.')
      return
    }
    if (type !== 'transfer' && !categoryId) {
      setError('Please pick a category.')
      return
    }
    if (type === 'transfer' && !accountId) {
      setError('Please pick the account to transfer from.')
      return
    }
    if (type === 'transfer' && toAccountId === accountId) {
      setError('Transfer destination must be a different account.')
      return
    }
    if (!accountId) {
      setError('Please pick an account.')
      return
    }

    // Backend phase replaces this with a Supabase insert.
    const payload = {
      transaction_type: type,
      amount: amountNumber.toFixed(2),
      category_id: type === 'transfer' ? null : Number(categoryId),
      account_id: accountId,
      ...(type === 'transfer' ? { to_account_id: toAccountId } : {}),
      description: description.trim(),
      transaction_date: new Date(date).toISOString(),
      location: location.trim() || null,
    }
    console.log('Transaction payload (demo):', payload)
    onClose()
    reset()
  }

  return (
    <Modal open={open} onClose={onClose} title="Add Transaction" maxWidth="max-w-md">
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
              onClick={() => {
                setType(tab.value)
                setCategoryId('')
              }}
              className={`rounded-xl px-2 py-2 text-sm font-semibold transition ${
                type === tab.value ? tab.active : 'text-ink/60 hover:text-ink'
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
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
            className={inputClass}
          />
        </div>

        {/* Category — expenses and income only */}
        {type !== 'transfer' && (
          <div>
            <label htmlFor="tx-category" className="mb-1 block text-sm font-medium text-ink/80">
              Category
            </label>
            <select
              id="tx-category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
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
        {type === 'transfer' ? (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="tx-from" className="mb-1 block text-sm font-medium text-ink/80">
                From
              </label>
              <select
                id="tx-from"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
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
                value={toAccountId}
                onChange={(e) => setToAccountId(e.target.value)}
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
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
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
            value={description}
            onChange={(e) => setDescription(e.target.value)}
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
              value={date}
              onChange={(e) => setDate(e.target.value)}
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
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g. KK Mart"
              className={inputClass}
            />
          </div>
        </div>

        {/* Receipt upload (UI only in this phase) */}
        <div>
          <label className="mb-1 block text-sm font-medium text-ink/80" htmlFor="tx-receipt">
            Receipt (optional)
          </label>
          <input
            id="tx-receipt"
            type="file"
            accept="image/*"
            className="w-full rounded-xl border border-dashed border-primary-light bg-primary-light/10 px-4 py-2.5 text-sm text-ink/60 file:mr-3 file:rounded-lg file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-white"
          />
        </div>

        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" className="flex-1">
            Save Transaction
          </Button>
        </div>
      </form>
    </Modal>
  )
}
