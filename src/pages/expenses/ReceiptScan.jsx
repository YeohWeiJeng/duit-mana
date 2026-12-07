/**
 * Receipt Scan page — the "smart" way to add an expense. Uploads run
 * REAL OCR in the browser via Tesseract.js (no server, no API key);
 * sample receipts simulate a canned extraction so the flow is demoable
 * without a photo. Every extracted field is an editable suggestion; the
 * user confirms account/category (receipts rarely state them) before
 * "Save as Transaction" hands the values to the Expenses page's
 * AddTransactionModal via router state (including the receipt file).
 */
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle2, FileImage, ScanLine, Sparkles } from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import Button from '../../components/common/Button'
import { getAccounts } from '../../services/accountService'
import { getCategories } from '../../services/expenseService'
import { extractReceipt } from '../../services/receiptOcr'
import { getPreferences } from '../../services/profileService'
import { useAuth } from '../../contexts/AuthContext'
import sampleReceipts from '../../data/mock/sampleReceipts.json'

const STEPS = ['Reading image', 'Detecting items', 'Extracting total']

/**
 * Builds the router state payload handed to the Expenses page. Mirrors
 * the AddTransactionModal field names so pre-filling stays trivial.
 */
function toPrefill(extraction) {
  return {
    transaction_type: 'expense',
    amount: extraction.total,
    category_id: String(extraction.category_id),
    account_id: extraction.account_id,
    // The receipt's merchant line maps to the merchant field for
    // merchant-based spending history.
    title: extraction.title ?? extraction.merchant ?? '',
    description: '',
    date: extraction.date,
    merchant: extraction.merchant ?? '',
    items: extraction.items ?? [],
    receiptFile: extraction.receiptFile ?? null,
  }
}

function nowLocal() {
  const d = new Date()
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 16)
}

export default function ReceiptScan() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [fileName, setFileName] = useState(null)
  const [previewUrl, setPreviewUrl] = useState(null)
  const [phase, setPhase] = useState('idle') // idle | scanning | done | error
  const [step, setStep] = useState(0)
  const [ocrProgress, setOcrProgress] = useState(0)
  const [error, setError] = useState('')
  const [extraction, setExtraction] = useState(null)
  const [accounts, setAccounts] = useState([])
  const [categories, setCategories] = useState([])
  const [imageFile, setImageFile] = useState(null)
  const timersRef = useRef([])

  // Clean up any pending scan timers if the user leaves mid-scan.
  useEffect(() => () => timersRef.current.forEach(clearTimeout), [])

  // Load account/category pickers; seed the account picker with the
  // user's default account preference when it exists.
  useEffect(() => {
    getAccounts()
      .then((rows) => {
        setAccounts(rows)
        const defaultId = getPreferences(profile).default_account_id
        if (defaultId && rows.some((a) => String(a.id) === String(defaultId))) {
          setExtraction((ex) => (ex && !ex.account_id ? { ...ex, account_id: String(defaultId) } : ex))
        }
      })
      .catch(() => setAccounts([]))
    getCategories()
      .then((rows) =>
        setCategories(rows.filter((c) => c.transaction_type === 'expense'))
      )
      .catch(() => setCategories([]))
    // Seed-once effect; profile changes don't need to re-seed a picker
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function simulate(name, receipt) {
    // Sample receipts skip OCR (no real image) and use canned data.
    timersRef.current.forEach(clearTimeout)
    timersRef.current = []
    setFileName(name)
    setPreviewUrl(null)
    setImageFile(null)
    setPhase('scanning')
    setStep(0)

    const date = new Date()
    date.setDate(date.getDate() - (receipt._days_ago ?? 0))
    date.setHours(receipt._hour ?? 12, receipt._minute ?? 0, 0, 0)

    const stepDuration = 900
    STEPS.forEach((_, i) => {
      timersRef.current.push(
        setTimeout(() => setStep(i + 1), stepDuration * (i + 1))
      )
    })
    timersRef.current.push(
      setTimeout(() => {
        const firstItem = receipt.items?.[0]?.name
        setExtraction({
          merchant: receipt.location || receipt.merchant,
          title: firstItem
            ? `${receipt.merchant} — ${firstItem}`
            : receipt.merchant,
          total: receipt.total,
          date: date.toISOString().slice(0, 16),
          items: receipt.items ?? [],
          category_id: '',
          account_id: '',
          receiptFile: null,
        })
        setPhase('done')
      }, stepDuration * STEPS.length + 400)
    )
  }

  async function runOcr(file) {
    timersRef.current.forEach(clearTimeout)
    timersRef.current = []
    setFileName(file.name)
    setImageFile(file)
    setPreviewUrl(URL.createObjectURL(file))
    setPhase('scanning')
    setStep(0)
    setError('')
    setOcrProgress(0)

    try {
      // Real browser OCR. The three UI steps track coarse phases while
      // the progress bar mirrors Tesseract's actual recognition progress.
      const result = await extractReceipt(file, (p) => setOcrProgress(p))
      setOcrProgress(1)
      setStep(STEPS.length)

      if (!result.total && !result.merchant) {
        setError(
          'Could not read this receipt clearly. Try a sharper, well-lit photo or fill the details in manually below.'
        )
      }
      const firstItem = result.items?.[0]?.name
      setExtraction({
        merchant: result.merchant ?? '',
        title: result.merchant
          ? firstItem
            ? `${result.merchant} — ${firstItem}`
            : result.merchant
          : '',
        total: result.total ?? '',
        date: result.date ?? nowLocal(),
        items: result.items ?? [],
        suggestedCategory: result.suggestedCategory,
        confidence: result.confidence,
        category_id: '',
        account_id: '',
        receiptFile: file,
      })
      setPhase('done')
    } catch (err) {
      setError(err.message ?? 'Receipt scanning failed. Please add the transaction manually.')
      setPhase('error')
    }
  }

  function handleUpload(e) {
    const file = e.target.files?.[0]
    if (!file) return
    runOcr(file)
  }

  function reset() {
    timersRef.current.forEach(clearTimeout)
    timersRef.current = []
    setFileName(null)
    setPreviewUrl(null)
    setImageFile(null)
    setPhase('idle')
    setStep(0)
    setOcrProgress(0)
    setExtraction(null)
    setError('')
  }

  function saveAsTransaction() {
    navigate('/expenses', { state: { prefill: toPrefill(extraction) } })
  }

  const inputClass =
    'w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'

  return (
    <MainLayout title="Scan Receipt">
      <div className="mx-auto max-w-2xl space-y-4">
        <p className="text-sm text-ink/60">
          Snap or upload a receipt and we'll pull out the total, items and
          merchant for you — just confirm and save.
        </p>

        {phase === 'idle' && (
          <>
            {/* Upload zone */}
            <label
              htmlFor="receipt-upload"
              className="flex cursor-pointer flex-col items-center gap-3 rounded-card border-2 border-dashed border-primary-light bg-white px-6 py-10 text-center transition hover:border-primary hover:bg-primary-light/20"
            >
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-light/40 text-primary">
                <FileImage size={26} />
              </span>
              <span className="text-sm font-semibold text-ink">
                Tap to upload a receipt
              </span>
              <span className="text-xs text-ink/50">
                JPG or PNG — scanned privately on your device
              </span>
              <input
                id="receipt-upload"
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={handleUpload}
              />
            </label>

            {/* Sample receipts for people without a real photo handy */}
            <section aria-labelledby="samples-heading">
              <h2
                id="samples-heading"
                className="mb-2 text-sm font-semibold text-ink"
              >
                No receipt on hand? Try a sample:
              </h2>
              <div className="grid gap-2 sm:grid-cols-2">
                {sampleReceipts.map((receipt) => (
                  <button
                    key={receipt.id}
                    type="button"
                    onClick={() => simulate(`${receipt.id}.jpg`, receipt)}
                    className="rounded-2xl border border-primary-light/60 bg-white px-4 py-3 text-left transition hover:border-primary hover:bg-primary-light/20"
                  >
                    <p className="text-sm font-medium text-ink">
                      {receipt.label}
                    </p>
                    <p className="text-xs text-ink/50">
                      {receipt.merchant} · RM {receipt.total}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          </>
        )}

        {phase !== 'idle' && (
          <section
            aria-label="Receipt preview"
            className="relative overflow-hidden rounded-card border border-primary-light/60 bg-white p-4 shadow-card"
          >
            <div className="flex h-56 items-center justify-center rounded-2xl bg-primary-light/20">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt={`Uploaded receipt: ${fileName}`}
                  className="max-h-full max-w-full rounded-xl object-contain"
                />
              ) : (
                <div className="text-center text-ink/50">
                  <ScanLine size={40} className="mx-auto" />
                  <p className="mt-2 text-xs font-medium">{fileName}</p>
                </div>
              )}
            </div>

            {phase === 'scanning' && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-4 top-4 h-56 rounded-2xl overflow-hidden"
              >
                <div className="absolute inset-x-0 h-1 animate-scan rounded-full bg-accent shadow-[0_0_16px_rgba(246,32,136,0.7)]" />
              </div>
            )}

            {/* Progress steps + real OCR progress */}
            <ul className="mt-4 space-y-2" aria-label="Scanning progress">
              {STEPS.map((label, i) => {
                const state =
                  phase === 'done' || step > i
                    ? 'done'
                    : step === i
                      ? 'active'
                      : 'waiting'
                return (
                  <li
                    key={label}
                    className="flex items-center gap-2 text-sm"
                    data-state={state}
                  >
                    {state === 'done' ? (
                      <CheckCircle2 size={16} className="text-income" />
                    ) : (
                      <span
                        className={`h-4 w-4 rounded-full border-2 ${
                          state === 'active'
                            ? 'animate-pulse border-accent'
                            : 'border-primary-light'
                        }`}
                      />
                    )}
                    <span
                      className={
                        state === 'done'
                          ? 'text-ink/60'
                          : state === 'active'
                            ? 'font-medium text-ink'
                            : 'text-ink/40'
                      }
                    >
                      {label}
                    </span>
                  </li>
                )
              })}
            </ul>

            {phase === 'scanning' && imageFile && (
              <div className="mt-3">
                <div
                  role="progressbar"
                  aria-valuenow={Math.round(ocrProgress * 100)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="OCR progress"
                  className="h-1.5 w-full overflow-hidden rounded-full bg-primary-light/40"
                >
                  <div
                    className="h-full rounded-full bg-accent transition-all"
                    style={{ width: `${Math.round(ocrProgress * 100)}%` }}
                  />
                </div>
                <p className="mt-1 text-xs text-ink/50">
                  Reading text on your device… {Math.round(ocrProgress * 100)}%
                </p>
              </div>
            )}
          </section>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-2xl border border-expense/30 bg-expense/10 px-4 py-3 text-sm text-expense"
          >
            {error}
          </div>
        )}

        {/* Editable extraction */}
        {phase === 'done' && extraction && (
          <section
            aria-labelledby="extraction-heading"
            className="rounded-card border border-primary-light/60 bg-white p-5 shadow-card"
          >
            <div className="flex items-center justify-between">
              <h2
                id="extraction-heading"
                className="flex items-center gap-2 text-base font-semibold text-ink"
              >
                <Sparkles size={18} className="text-accent" />
                Extracted details
              </h2>
              <span className="rounded-full bg-teal/40 px-2.5 py-1 text-xs font-semibold text-ink/70">
                {extraction.confidence ?? 80}% confident
              </span>
            </div>
            <p className="mt-1 text-xs text-ink/50">
              Check everything below and fix anything the scanner got wrong.
            </p>

            <form
              id="extraction-form"
              aria-label="Edit extracted details"
              className="mt-4 space-y-4"
              onSubmit={(e) => {
                e.preventDefault()
                saveAsTransaction()
              }}
            >
              <div>
                <label
                  htmlFor="ex-title"
                  className="mb-1 block text-sm font-medium text-ink/80"
                >
                  Title
                </label>
                <input
                  id="ex-title"
                  type="text"
                  value={extraction.title ?? ''}
                  onChange={(e) =>
                    setExtraction({ ...extraction, title: e.target.value })
                  }
                  className={inputClass}
                />
                <p className="mt-1 text-xs text-ink/50">
                  Suggested from the merchant and first item — edit freely.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="ex-total"
                    className="mb-1 block text-sm font-medium text-ink/80"
                  >
                    Total (RM)
                  </label>
                  <input
                    id="ex-total"
                    type="number"
                    min="0"
                    step="0.01"
                    value={extraction.total}
                    onChange={(e) =>
                      setExtraction({ ...extraction, total: e.target.value })
                    }
                    className={inputClass}
                  />
                </div>
                <div>
                  <label
                    htmlFor="ex-date"
                    className="mb-1 block text-sm font-medium text-ink/80"
                  >
                    Date &amp; time
                  </label>
                  <input
                    id="ex-date"
                    type="datetime-local"
                    value={extraction.date}
                    onChange={(e) =>
                      setExtraction({ ...extraction, date: e.target.value })
                    }
                    className={inputClass}
                  />
                </div>
              </div>

              {/* Category — pre-suggested from keywords; receipts don't
                  state categories, so the user confirms */}
              <div>
                <label
                  htmlFor="ex-category"
                  className="mb-1 block text-sm font-medium text-ink/80"
                >
                  Category{' '}
                  {extraction.suggestedCategory && (
                    <span className="text-xs font-normal text-ink/50">
                      (suggested: {extraction.suggestedCategory})
                    </span>
                  )}
                </label>
                <select
                  id="ex-category"
                  value={extraction.category_id}
                  onChange={(e) =>
                    setExtraction({ ...extraction, category_id: e.target.value })
                  }
                  className={inputClass}
                >
                  <option value="">Choose a category</option>
                  {categories
                    .slice()
                    .sort((a, b) =>
                      a.name === extraction.suggestedCategory
                        ? -1
                        : b.name === extraction.suggestedCategory
                          ? 1
                          : 0
                    )
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </div>

              {/* Account — never on a receipt; the user picks the wallet */}
              <div>
                <label
                  htmlFor="ex-account"
                  className="mb-1 block text-sm font-medium text-ink/80"
                >
                  Account used
                </label>
                <select
                  id="ex-account"
                  value={extraction.account_id}
                  onChange={(e) =>
                    setExtraction({ ...extraction, account_id: e.target.value })
                  }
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

              <div>
                <label
                  htmlFor="ex-merchant-edit"
                  className="mb-1 block text-sm font-medium text-ink/80"
                >
                  Merchant
                </label>
                <input
                  id="ex-merchant-edit"
                  type="text"
                  value={extraction.merchant}
                  onChange={(e) =>
                    setExtraction({ ...extraction, merchant: e.target.value })
                  }
                  placeholder="e.g. Restoran Nasi Kandar Pulau"
                  className={inputClass}
                />
              </div>

              {/* Line items the scanner found */}
              {extraction.items?.length > 0 && (
                <div>
                  <p className="mb-1 text-sm font-medium text-ink/80">Items</p>
                  <ul className="divide-y divide-primary-light/40 rounded-2xl border border-primary-light/60">
                    {extraction.items.map((item, i) => (
                      <li
                        key={`${item.name}-${i}`}
                        className="flex items-center justify-between px-4 py-2 text-sm"
                      >
                        <span className="text-ink">{item.name}</span>
                        <span className="font-medium text-ink/70">
                          RM {Number(item.price).toFixed(2)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex gap-2 pt-1">
                <Button
                  type="button"
                  variant="secondary"
                  className="flex-1"
                  onClick={reset}
                >
                  Scan Another
                </Button>
                <Button
                  type="submit"
                  className="flex-1"
                  disabled={!extraction.total || !extraction.category_id || !extraction.account_id}
                >
                  Save as Transaction
                </Button>
              </div>
              {(!extraction.total || !extraction.category_id || !extraction.account_id) && (
                <p className="text-xs text-ink/50">
                  Fill in the total, category and account to save.
                </p>
              )}
            </form>
          </section>
        )}
      </div>
    </MainLayout>
  )
}
