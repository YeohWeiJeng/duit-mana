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
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  FileImage,
  Pencil,
  Plus,
  ScanLine,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import Button from '../../components/common/Button'
import AddTransactionModal from '../../components/common/AddTransactionModal'
import { useFab } from '../../components/common/FabContext'
import { getAccounts } from '../../services/accountService'
import { getCategories } from '../../services/expenseService'
import { extractReceipt } from '../../services/receiptOcr'
import { getPreferences } from '../../services/profileService'
import { useAuth } from '../../hooks/useAuth'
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
  const fab = useFab()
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
  const [dragActive, setDragActive] = useState(false)
  const [zoomed, setZoomed] = useState(false)
  const previewUrlRef = useRef(null)
  const timersRef = useRef([])
  // Live camera capture: getUserMedia stream rendered into an overlay so
  // mobile users can snap a receipt directly instead of picking a file.
  const [cameraOpen, setCameraOpen] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const videoRef = useRef(null)
  const streamRef = useRef(null)

  // Resolve the user's default account preference against the loaded
  // accounts so extractions can pre-select it (empty when unset/missing).
  function preferredAccountId() {
    const prefId = getPreferences(profile).default_account_id
    if (!prefId) return ''
    return accounts.some((a) => String(a.id) === String(prefId))
      ? String(prefId)
      : ''
  }

  // Register the mobile bottom-bar + button to open AddTransactionModal.
  useEffect(() => {
    fab?.setAction({
      label: 'Add Transaction',
      content: <AddTransactionModal />,
    })
    return () => fab?.setAction(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- register once
  }, [])

  // Clean up any pending scan timers if the user leaves mid-scan.
  useEffect(() => () => timersRef.current.forEach(clearTimeout), [])

  // Release the preview blob URL when it is replaced or on unmount.
  useEffect(() => () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
  }, [])

  // Stop the camera stream when the overlay closes or the page unmounts.
  useEffect(() => {
    if (!cameraOpen) return
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
  }, [cameraOpen])

  function setPreview(file) {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    const next = file ? URL.createObjectURL(file) : null
    previewUrlRef.current = next
    setPreviewUrl(next)
  }

  async function openCamera() {
    setCameraError('')
    setCameraOpen(true)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 } },
        audio: false,
      })
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play().catch(() => {})
      }
    } catch (err) {
      streamRef.current = null
      setCameraError(
        err?.name === 'NotAllowedError'
          ? 'Camera permission was denied. Allow camera access, or upload a photo instead.'
          : 'Camera is not available on this device. Upload a photo instead.'
      )
    }
  }

  function closeCamera() {
    setCameraOpen(false)
    setCameraError('')
  }

  function capturePhoto() {
    const video = videoRef.current
    if (!video || !video.videoWidth) return
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext('2d').drawImage(video, 0, 0)
    canvas.toBlob(
      (blob) => {
        if (!blob) return
        const stamp = new Date().toISOString().replace(/[:.]/g, '-')
        const file = new File([blob], `receipt-${stamp}.jpg`, { type: 'image/jpeg' })
        closeCamera()
        runOcr(file)
      },
      'image/jpeg',
      0.92
    )
  }

  // Load account/category pickers.
  useEffect(() => {
    getAccounts().then(setAccounts).catch(() => setAccounts([]))
    getCategories()
      .then((rows) =>
        setCategories(rows.filter((c) => c.transaction_type === 'expense'))
      )
      .catch(() => setCategories([]))
  }, [])

  /** If OCR suggested a category that exists in the expense list,
   *  pre-select its id so the user only has to confirm. */
  function suggestedCategoryId(name) {
    if (!name) return ''
    const match = categories.find((c) => c.name === name)
    return match ? String(match.id) : ''
  }

  function simulate(name, receipt) {
    // Sample receipts skip OCR (no real image) and use canned data.
    timersRef.current.forEach(clearTimeout)
    timersRef.current = []
    setFileName(name)
    setPreview(null)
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
          account_id: preferredAccountId(),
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
    setPreview(file)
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
        source: result.source ?? 'local-ocr',
        category_id: suggestedCategoryId(result.suggestedCategory),
        account_id: preferredAccountId(),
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
    if (!file || !isReceiptImage(file)) return
    runOcr(file)
    // Allow re-picking the same file from the hidden input
    e.target.value = ''
  }

  // HEIC/HEIF photos (iOS default) often arrive with an empty MIME type
  // from drag-and-drop, so the extension is trusted as a fallback.
  function isReceiptImage(file) {
    if (!file) return false
    return file.type.startsWith('image/') || /\.hei[cf]$/i.test(file.name)
  }

  function handleDrop(e) {
    e.preventDefault()
    setDragActive(false)
    const file = e.dataTransfer?.files?.[0]
    if (isReceiptImage(file)) runOcr(file)
  }

  function reset() {
    timersRef.current.forEach(clearTimeout)
    timersRef.current = []
    setPreview(null)
    setFileName(null)
    setImageFile(null)
    setPhase('idle')
    setStep(0)
    setOcrProgress(0)
    setExtraction(null)
    setError('')
  }

  /** Navigate to /expenses with no prefill so the user can key the
   *  transaction in themselves after a failed scan. */
  function enterManually() {
    navigate('/expenses', { state: { prefill: null } })
  }

  function saveAsTransaction() {
    navigate('/expenses', { state: { prefill: toPrefill(extraction) } })
  }

  function updateItem(index, patch) {
    setExtraction((ex) => ({
      ...ex,
      items: ex.items.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    }))
  }

  function removeItem(index) {
    setExtraction((ex) => ({
      ...ex,
      items: ex.items.filter((_, i) => i !== index),
    }))
  }

  function addItem() {
    setExtraction((ex) => ({
      ...ex,
      items: [...(ex.items ?? []), { name: '', price: 0 }],
    }))
  }

  const inputClass =
    'w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'

  const itemsSum = (extraction?.items ?? []).reduce(
    (s, item) => s + (Number(item.price) || 0),
    0
  )
  const showItemsSum =
    phase === 'done' &&
    (extraction?.items?.length ?? 0) > 0 &&
    Number(extraction.total) > 0 &&
    Math.abs(itemsSum - Number(extraction.total)) > 0.01

  // Non-idle phases get a wide two-column layout; idle stays centered.
  const containerWidth = phase === 'idle' ? 'max-w-2xl' : 'max-w-5xl'

  return (
    <MainLayout title="Scan Receipt">
      <div className={`mx-auto ${containerWidth} space-y-4`}>
        <div className="flex items-center justify-between gap-3">
          <Link
            to="/expenses"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-ink/60 transition hover:text-primary"
          >
            <ArrowLeft size={16} />
            Back to Expenses
          </Link>
        </div>
        <p className="text-sm text-ink/60">
          Snap or upload a receipt and we'll pull out the total, items and
          merchant for you — just confirm and save.
        </p>

        {phase === 'idle' && (
          <>
            {/* Capture options: camera snap (mobile only) + file upload */}
            <div className="grid gap-3">
              <button
                type="button"
                onClick={openCamera}
                className="flex cursor-pointer flex-col items-center gap-3 rounded-card bg-primary px-6 py-8 text-center text-white shadow-card transition hover:bg-primary/90 sm:hidden"
              >
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/15">
                  <Camera size={26} />
                </span>
                <span className="text-sm font-semibold">Snap with camera</span>
                <span className="text-xs text-white/70">
                  Point at the receipt and capture
                </span>
              </button>
              <label
                htmlFor="receipt-upload"
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragActive(true)
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                className={`flex cursor-pointer flex-col items-center gap-3 rounded-card border-2 border-dashed bg-white px-6 py-8 text-center transition ${
                  dragActive
                    ? 'border-accent bg-accent/10'
                    : 'border-primary-light hover:border-primary hover:bg-primary-light/20'
                }`}
              >
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-light/40 text-primary">
                  <FileImage size={26} />
                </span>
                <span className="text-sm font-semibold text-ink">
                  Tap to upload a receipt
                </span>
                <span className="text-xs text-ink/50">
                  JPG, PNG or HEIC — scanned with AI, with on-device fallback
                </span>
                <input
                  id="receipt-upload"
                  type="file"
                  accept="image/*,.heic,.heif"
                  className="sr-only"
                  onChange={handleUpload}
                />
              </label>
            </div>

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

        {/* Phase !== idle: two-column desktop layout (preview | form) */}
        {phase !== 'idle' && phase !== 'error' && (
          <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
            {/* Receipt preview column — sticky so it stays visible while
                the user edits the extracted details */}
            <section
              aria-label="Receipt preview"
              className="relative overflow-hidden rounded-card border border-primary-light/60 bg-white p-4 shadow-card lg:sticky lg:top-4"
            >
              <button
                type="button"
                onClick={() => previewUrl && setZoomed(true)}
                disabled={!previewUrl}
                aria-label={previewUrl ? 'Zoom receipt' : 'Receipt preview'}
                className="flex h-56 w-full items-center justify-center rounded-2xl bg-primary-light/20 transition hover:bg-primary-light/30 disabled:cursor-default"
              >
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
              </button>

              {phase === 'scanning' && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-4 top-4 h-56 rounded-2xl overflow-hidden"
                >
                  <div className="absolute inset-x-0 h-1 animate-scan rounded-full bg-accent shadow-[0_0_16px_rgba(246,32,136,0.7)]" />
                </div>
              )}

              {/* While scanning: verbose step list + real OCR progress.
                  Once done: compact summary strip keeps the form
                  front-and-center. */}
              {phase === 'scanning' ? (
                <>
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

                  {imageFile && (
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
                </>
              ) : (
                <p
                  aria-label="Scanning progress"
                  className="mt-3 flex items-center gap-2 text-sm text-ink/60"
                >
                  <CheckCircle2 size={16} className="shrink-0 text-income" />
                  Scan complete — {STEPS.length} of {STEPS.length} steps done
                </p>
              )}
            </section>

            {/* Extracted details column */}
            {phase === 'done' && extraction && (
              <ExtractionForm
                extraction={extraction}
                setExtraction={setExtraction}
                accounts={accounts}
                categories={categories}
                inputClass={inputClass}
                itemsSum={itemsSum}
                showItemsSum={showItemsSum}
                onReset={reset}
                onSave={saveAsTransaction}
                updateItem={updateItem}
                removeItem={removeItem}
                addItem={addItem}
              />
            )}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className={`rounded-2xl border border-expense/30 bg-expense/10 px-4 py-3 text-sm text-expense ${
              phase === 'error' ? 'space-y-3' : ''
            }`}
          >
            {error}
            {phase === 'error' && (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={reset}>
                  Try Again
                </Button>
                <Button onClick={enterManually}>Enter Manually</Button>
              </div>
            )}
          </div>
        )}

        {phase === 'error' && (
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
          </section>
        )}
      </div>

      {/* Receipt zoom lightbox for reading small print */}
      {zoomed && previewUrl && (
        <div
          role="dialog"
          aria-label="Zoomed receipt"
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/90 p-6"
          onClick={() => setZoomed(false)}
        >
          <button
            type="button"
            aria-label="Close zoom"
            onClick={() => setZoomed(false)}
            className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white transition hover:bg-white/20"
          >
            <X size={20} />
          </button>
          <img
            src={previewUrl}
            alt={`Zoomed receipt: ${fileName}`}
            className="max-h-full max-w-full rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      {/* Live camera capture overlay (rear camera on mobile) */}
      {cameraOpen && (
        <div
          role="dialog"
          aria-label="Camera capture"
          className="fixed inset-0 z-50 flex flex-col bg-black/90"
        >
          <div className="flex items-center justify-between px-4 py-3 text-white">
            <p className="text-sm font-semibold">Position the receipt inside the frame</p>
            <button
              type="button"
              aria-label="Close camera"
              onClick={closeCamera}
              className="rounded-full bg-white/10 p-2 transition hover:bg-white/20"
            >
              <X size={20} />
            </button>
          </div>
          <div className="relative flex flex-1 items-center justify-center overflow-hidden">
            <video
              ref={videoRef}
              playsInline
              muted
              aria-label="Camera preview"
              className="h-full w-full object-contain"
            />
            {/* Framing guides */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-6 rounded-3xl border-2 border-dashed border-white/50"
            />
            {cameraError && (
              <div className="absolute inset-x-6 top-6 rounded-2xl border border-expense/30 bg-expense/10 px-4 py-3 text-sm text-white">
                {cameraError}
                <button
                  type="button"
                  onClick={closeCamera}
                  className="mt-2 block w-full rounded-xl bg-white/15 px-3 py-2 text-xs font-semibold transition hover:bg-white/25"
                >
                  Close and upload instead
                </button>
              </div>
            )}
          </div>
          <div className="flex justify-center px-4 py-6">
            <button
              type="button"
              onClick={capturePhoto}
              disabled={!!cameraError}
              aria-label="Capture receipt photo"
              className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white/70 bg-white/20 transition active:scale-95 disabled:opacity-40"
            >
              <span className="h-12 w-12 rounded-full bg-white" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </MainLayout>
  )
}

/** Editable extraction form, split out so the two-column layout stays
 *  readable. Field labels/ids mirror the original single-column markup. */
function ExtractionForm({
  extraction,
  setExtraction,
  accounts,
  categories,
  inputClass,
  itemsSum,
  showItemsSum,
  onReset,
  onSave,
  updateItem,
  removeItem,
  addItem,
}) {
  const [editingIndex, setEditingIndex] = useState(null)

  return (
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
        {extraction.source === 'ai-vision' ? (
          <>
            Scanned with <span className="font-medium text-ink/60">AI Vision</span> — check anything
            the scanner got wrong.
          </>
        ) : (
          <>
            Scanned with <span className="font-medium text-ink/60">local OCR fallback</span> — check
            anything the scanner got wrong. If you were online, the Edge Function deployment or
            Gemini API key may need attention.
          </>
        )}
      </p>

      <form
        id="extraction-form"
        aria-label="Edit extracted details"
        className="mt-4 space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          onSave()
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
            {showItemsSum && (
              <p className="mt-1 text-xs text-ink/50">
                Items sum to RM {itemsSum.toFixed(2)} — differs from the total.
              </p>
            )}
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

        {/* Line items the scanner found — editable in place */}
        {(extraction.items?.length > 0 || editingIndex !== null) && (
          <div>
            <div className="mb-1 flex items-center justify-between">
              <p className="text-sm font-medium text-ink/80">Items</p>
              <button
                type="button"
                onClick={() => {
                  const nextIndex = extraction.items?.length ?? 0
                  addItem()
                  setEditingIndex(nextIndex)
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary transition hover:text-primary/80"
              >
                <Plus size={14} />
                Add item
              </button>
            </div>
            <ul className="divide-y divide-primary-light/40 rounded-2xl border border-primary-light/60">
              {extraction.items?.map((item, i) => (
                <li
                  key={i}
                  className="flex items-center justify-between gap-2 px-4 py-2 text-sm"
                >
                  {editingIndex === i ? (
                    <span className="flex flex-1 items-center gap-2">
                      <input
                        type="text"
                        value={item.name}
                        aria-label={`Item ${i + 1} name`}
                        onChange={(e) => updateItem(i, { name: e.target.value })}
                        className="min-w-0 flex-1 rounded-lg border border-primary-light px-2 py-1 text-sm text-ink outline-none focus:border-primary"
                      />
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.price}
                        aria-label={`Item ${i + 1} price`}
                        onChange={(e) =>
                          updateItem(i, { price: e.target.value })
                        }
                        className="w-20 rounded-lg border border-primary-light px-2 py-1 text-sm text-ink outline-none focus:border-primary"
                      />
                      <button
                        type="button"
                        aria-label={`Done editing item ${i + 1}`}
                        onClick={() => setEditingIndex(null)}
                        className="shrink-0 rounded-lg bg-primary-light/40 px-2 py-1 text-xs font-semibold text-primary"
                      >
                        Done
                      </button>
                    </span>
                  ) : (
                    <>
                      <span className="min-w-0 flex-1 text-ink">{item.name}</span>
                      <span className="shrink-0 font-medium text-ink/70">
                        RM {Number(item.price).toFixed(2)}
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          aria-label={`Edit item ${i + 1}`}
                          onClick={() => setEditingIndex(i)}
                          className="rounded-lg p-1.5 text-ink/40 transition hover:bg-primary-light/30 hover:text-primary"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove item ${i + 1}`}
                          onClick={() => {
                            removeItem(i)
                            setEditingIndex(null)
                          }}
                          className="rounded-lg p-1.5 text-ink/40 transition hover:bg-expense/10 hover:text-expense"
                        >
                          <Trash2 size={14} />
                        </button>
                      </span>
                    </>
                  )}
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
            onClick={onReset}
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
  )
}
