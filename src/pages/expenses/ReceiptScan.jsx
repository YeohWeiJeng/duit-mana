/**
 * Receipt Scan page — the "smart" way to add an expense. UI-only demo:
 * uploading an image (or picking a sample) plays a short simulated
 * scanning animation, then shows an editable extraction that was
 * hardcoded in mock data. "Save as Transaction" hands the extracted
 * values to the Expenses page's AddTransactionModal via router state.
 * The backend phase will swap the fake extraction for a real OCR call.
 */
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle2, FileImage, ScanLine, Sparkles } from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import Button from '../../components/common/Button'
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
    description: extraction.merchant,
    date: extraction.date,
    location: extraction.location,
  }
}

export default function ReceiptScan() {
  const navigate = useNavigate()
  const [fileName, setFileName] = useState(null)
  const [previewUrl, setPreviewUrl] = useState(null)
  const [phase, setPhase] = useState('idle') // idle | scanning | done
  const [step, setStep] = useState(0)
  const [extraction, setExtraction] = useState(null)
  const timersRef = useRef([])

  // Clean up any pending scan timers if the user leaves mid-scan.
  useEffect(() => () => timersRef.current.forEach(clearTimeout), [])

  function runSimulation(name, url, receipt) {
    timersRef.current.forEach(clearTimeout)
    timersRef.current = []

    setFileName(name)
    setPreviewUrl(url)
    setPhase('scanning')
    setStep(0)

    // Walk through the three fake steps, then reveal the extraction.
    const stepDuration = 900
    STEPS.forEach((_, i) => {
      timersRef.current.push(
        setTimeout(() => setStep(i + 1), stepDuration * (i + 1))
      )
    })
    timersRef.current.push(
      setTimeout(() => {
        setExtraction(receipt)
        setPhase('done')
      }, stepDuration * STEPS.length + 400)
    )
  }

  function pickSample(receipt) {
    const date = new Date()
    date.setDate(date.getDate() - (receipt._days_ago ?? 0))
    date.setHours(receipt._hour ?? 12, receipt._minute ?? 0, 0, 0)
    runSimulation(
      `${receipt.id}.jpg`,
      null,
      {
        ...receipt,
        date: date.toISOString().slice(0, 16),
        items: receipt.items,
      }
    )
  }

  function handleUpload(e) {
    const file = e.target.files?.[0]
    if (!file) return
    // Any uploaded image gets the first sample's extraction — a real
    // backend phase would send the image to an OCR service instead.
    const receipt = sampleReceipts[0]
    const date = new Date()
    date.setDate(date.getDate() - (receipt._days_ago ?? 0))
    date.setHours(receipt._hour ?? 12, receipt._minute ?? 0, 0, 0)
    runSimulation(
      file.name,
      URL.createObjectURL(file),
      {
        ...receipt,
        date: date.toISOString().slice(0, 16),
        items: receipt.items,
      }
    )
  }

  function reset() {
    timersRef.current.forEach(clearTimeout)
    timersRef.current = []
    setFileName(null)
    setPreviewUrl(null)
    setPhase('idle')
    setStep(0)
    setExtraction(null)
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
                JPG or PNG — processing happens on your device in this demo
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
                    onClick={() => pickSample(receipt)}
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
            className="relative overflow-hidden rounded-card border border-primary-light/60 bg-white p-4 shadow-[0_8px_24px_rgba(17,17,17,0.08)]"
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

            {/* Progress steps */}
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
          </section>
        )}

        {/* Editable extraction */}
        {phase === 'done' && extraction && (
          <section
            aria-labelledby="extraction-heading"
            className="rounded-card border border-primary-light/60 bg-white p-5 shadow-[0_8px_24px_rgba(17,17,17,0.08)]"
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
                {extraction.confidence}% confident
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
                  htmlFor="ex-merchant"
                  className="mb-1 block text-sm font-medium text-ink/80"
                >
                  Merchant / description
                </label>
                <input
                  id="ex-merchant"
                  type="text"
                  value={extraction.merchant}
                  onChange={(e) =>
                    setExtraction({ ...extraction, merchant: e.target.value })
                  }
                  className={inputClass}
                />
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

              <div>
                <label
                  htmlFor="ex-location"
                  className="mb-1 block text-sm font-medium text-ink/80"
                >
                  Location
                </label>
                <input
                  id="ex-location"
                  type="text"
                  value={extraction.location}
                  onChange={(e) =>
                    setExtraction({ ...extraction, location: e.target.value })
                  }
                  className={inputClass}
                />
              </div>

              {/* Line items the scanner found */}
              <div>
                <p className="mb-1 text-sm font-medium text-ink/80">Items</p>
                <ul className="divide-y divide-primary-light/40 rounded-2xl border border-primary-light/60">
                  {extraction.items.map((item) => (
                    <li
                      key={item.name}
                      className="flex items-center justify-between px-4 py-2 text-sm"
                    >
                      <span className="text-ink">{item.name}</span>
                      <span className="font-medium text-ink/70">
                        RM {item.price}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="flex gap-2 pt-1">
                <Button
                  type="button"
                  variant="secondary"
                  className="flex-1"
                  onClick={reset}
                >
                  Scan Another
                </Button>
                <Button type="submit" className="flex-1">
                  Save as Transaction
                </Button>
              </div>
            </form>
          </section>
        )}
      </div>
    </MainLayout>
  )
}
