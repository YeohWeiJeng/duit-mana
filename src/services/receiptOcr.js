import { createWorker } from 'tesseract.js'
import { compressImage } from '../utils/compressImage'

/**
 * receiptOcr — real receipt text extraction. Tries the AI Vision Edge
 * Function (`scan-receipt`, Gemini Flash server-side) first for fast,
 * accurate structured extraction; if the user is offline, unauthenticated,
 * the function isn't deployed, or it errors, falls back automatically to
 * local Tesseract.js OCR parsed with Malaysian-receipt heuristics. Every
 * extracted field is a *suggestion* the user confirms/edits before saving.
 */

const RECEIPT_IMAGE_WIDTH = 1400

// AI Vision progress mapping: coarse phases glide smoothly 0 → 1 while
// the Edge Function does its work (its internal progress isn't visible).
const AI_PHASES = {
  preparing: 0.1,
  analyzing: 0.45,
  done: 1,
}

function reportProgress(onProgress, fraction) {
  if (onProgress) onProgress(Math.min(1, Math.max(0, fraction)))
}

/** Converts a File/Blob into a base64 string (no data URL prefix). */
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result)
      resolve(result.slice(result.indexOf(',') + 1))
    }
    reader.onerror = () => reject(reader.error ?? new Error('Could not read image.'))
    reader.readAsDataURL(blob)
  })
}

/**
 * AI Vision path: compress client-side, then invoke the `scan-receipt`
 * Edge Function (which holds the Gemini key server-side). Returns the
 * standard extraction shape, or null when the path is unavailable/failed
 * so the caller can fall back to local OCR.
 */
async function extractWithVision(file, onProgress) {
  reportProgress(onProgress, AI_PHASES.preparing)

  let compressed
  try {
    compressed = await compressImage(file, { maxWidth: RECEIPT_IMAGE_WIDTH, quality: 0.85 })
  } catch {
    compressed = file
  }

  const imageBase64 = await blobToBase64(compressed)
  const mimeType = compressed.type || 'image/jpeg'

  reportProgress(onProgress, AI_PHASES.analyzing)

  // supabase is imported lazily so environments without a configured
  // client (or the test mock) fall back instead of crashing the import.
  const { supabase } = await import('../lib/supabaseClient')
  const { data, error } = await supabase.functions.invoke('scan-receipt', {
    body: { imageBase64, mimeType },
  })
  if (error) throw error

  if (!data || typeof data !== 'object') return null
  if (data.total == null && !data.merchant && !(data.items?.length > 0)) {
    // The model answered but found nothing usable — let local OCR try.
    return null
  }
  reportProgress(onProgress, AI_PHASES.done)
  return {
    rawText: data.rawText ?? '',
    merchant: data.merchant ?? null,
    total: data.total ?? null,
    date: data.date ?? null,
    items: Array.isArray(data.items) ? data.items : [],
    suggestedCategory: data.suggestedCategory ?? 'Others',
    confidence: typeof data.confidence === 'number' ? data.confidence : 60,
    source: 'ai-vision',
  }
}

// ---------------------------------------------------------------------------
// Local Tesseract.js fallback pipeline
// ---------------------------------------------------------------------------

// Workers are expensive (~2-4s to initialise), so one is created lazily
// and reused for every scan instead of recreate/terminate per call.
let workerPromise = null

function getWorker() {
  if (!workerPromise) {
    workerPromise = createWorker('eng', 1, {
      logger: (m) => {
        if (m.status === 'recognizing text' && typeof m.progress === 'number') {
          reportProgress(
            onProgressRef.current,
            0.35 + m.progress * 0.6 // OCR is the 35%..95% band of the fallback pipeline
          )
        }
      },
    })
  }
  return workerPromise
}

// The worker logger is bound at creation, so recognition progress is
// routed through this ref to the caller of the *current* scan.
const onProgressRef = { current: null }

/**
 * Grayscale + contrast boost so thermal-receipt text separates from the
 * paper before recognition.
 */
function preprocessCanvas(canvas) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const px = imageData.data
  for (let i = 0; i < px.length; i += 4) {
    const gray = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]
    // Contrast boost around the midpoint.
    const boosted = Math.max(0, Math.min(255, (gray - 128) * 1.6 + 128))
    px[i] = px[i + 1] = px[i + 2] = boosted
  }
  ctx.putImageData(imageData, 0, 0)
  return canvas
}

/** Renders the image source onto a resized canvas (max 1400px wide). */
async function toPreprocessedCanvas(imageSource) {
  const compress = async () => {
    try {
      return await compressImage(imageSource, { maxWidth: RECEIPT_IMAGE_WIDTH, quality: 0.9 })
    } catch {
      return imageSource
    }
  }
  const source = await compress()

  const bitmap = await createImageBitmap(source)
  const scale = Math.min(1, RECEIPT_IMAGE_WIDTH / bitmap.width)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close?.()
  return preprocessCanvas(canvas)
}

/**
 * Runs local OCR on an image file/blob/canvas and returns the raw text.
 * `onProgress` receives 0..1.
 */
export async function readReceiptText(imageSource, onProgress) {
  const worker = await getWorker()
  onProgressRef.current = onProgress
  try {
    // Blob/File inputs must be rendered + preprocessed before recognition
    // (a plain string URL can be passed to the worker directly). Note that
    // uploaded Files ARE Blobs, so checking the type alone is enough.
    let target = imageSource
    if (typeof imageSource !== 'string' && typeof createImageBitmap === 'function') {
      try {
        target = await toPreprocessedCanvas(imageSource)
      } catch {
        target = imageSource // undecodable image — let the worker try raw
      }
    }
    const { data } = await worker.recognize(target, undefined, {
      tessedit_pageseg_mode: '6', // single uniform block of text
      preserve_interword_spaces: '1',
    })
    return data.text ?? ''
  } finally {
    onProgressRef.current = null
  }
}

/**
 * Extracts the total amount — the hardest field. Strategies, in order:
 * 1. Lines containing TOTAL/AMOUNT DUE/GRAND TOTAL/BALANCE (excluding
 *    SUBTOTAL and lines that merely mention "total" elsewhere); on a
 *    keyword line the LAST decimal amount wins (receipts print the total
 *    at the end of the line, after item counts like "TOTAL 2 ITEMS 18.50").
 * 2. The largest RM-prefixed number on the receipt.
 * 3. The largest standalone decimal number.
 */
export function extractTotal(text) {
  const lines = text.split('\n').map((l) => l.trim())
  const decimals = (s) => {
    const matches = s.replace(/,/g, '').match(/\d+\.\d{2}/g) ?? []
    return matches.map(parseFloat)
  }

  const totalKeywords =
    /(?:GRAND\s*TOTAL|TOTAL\s*DUE|AMOUNT\s*DUE|TOTAL\s*AMOUNT|TOTAL:|TOTAL\b)/i
  const skipWords = /SUB\s*TOTAL|SUBTOTAL|TENDER|CASH|CHANGE|CARD|POINTS|SAVING|DISCOUNT|BALANCE\s*BF/i

  // 1. keyword lines — last decimal amount on the line is the total
  for (const line of lines) {
    if (totalKeywords.test(line) && !skipWords.test(line)) {
      const values = decimals(line).filter((v) => v > 0)
      if (values.length) return values[values.length - 1]
    }
  }
  // 2. RM-prefixed numbers
  let best = null
  for (const line of lines) {
    if (skipWords.test(line)) continue
    const m = line.match(/(?:RM|MYR)\s*(\d+(?:\.\d{1,2})?)/i)
    if (m) {
      const v = parseFloat(m[1])
      if (best === null || v > best) best = v
    }
  }
  if (best != null) return best
  // 3. largest decimal on the receipt
  for (const line of lines) {
    if (skipWords.test(line)) continue
    const values = decimals(line)
    for (const v of values) {
      if (best === null || v > best) best = v
    }
  }
  return best
}

const MONTH_NAMES = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
}

/** Extracts the receipt date (dd/mm/yyyy, dd-mm-yy, yyyy-mm-dd, and
 *  Malaysian month names like "05 DEC 2026" or "5 Dec 26"). */
export function extractDate(text) {
  const m = text.match(
    /(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})|(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})/
  )
  if (m) {
    let day, month, year
    if (m[4]) {
      // yyyy-mm-dd
      year = Number(m[4])
      month = Number(m[5])
      day = Number(m[6])
    } else {
      day = Number(m[1])
      month = Number(m[2])
      year = Number(m[3])
      if (year < 100) year += 2000
    }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return formatDate(year, month, day)
    }
    return null
  }

  // Month-name form: "05 DEC 2026" / "5 DECEMBER 26"
  const named = text.match(
    /\b(\d{1,2})\s+([A-Za-z]{3,9})\.?\s+(\d{2,4})\b/
  )
  if (named) {
    const name = named[2].toLowerCase()
    const month = MONTH_NAMES[name] ?? MONTH_NAMES[name.slice(0, 4)] ?? MONTH_NAMES[name.slice(0, 3)]
    if (month) {
      let year = Number(named[3])
      if (year < 100) year += 2000
      const day = Number(named[1])
      if (day >= 1 && day <= 31) return formatDate(year, month, day)
    }
  }
  return null
}

function formatDate(year, month, day) {
  const d = new Date(year, month - 1, day, 12, 0, 0)
  if (Number.isNaN(d.getTime())) return null
  // datetime-local format used by the form
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T12:00`
}

/**
 * Extracts the merchant — the first meaningful line of the receipt that
 * isn't noise (phone numbers, addresses, "RECEIPT"/"INVOICE" headers).
 * Malaysian business suffixes like "SDN BHD" are valid header content,
 * NOT noise.
 */
export function extractMerchant(text) {
  const noise =
    /^[\s\d\-+()]+$|receipt|invoice|tax|gst|sst|member|welcome|thank|terima|kasih|www\.|\.com|tel:|fax:/i
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (line.length < 3) continue
    if (noise.test(line)) continue
    if (/^\d/.test(line)) continue
    return line.slice(0, 60)
  }
  return null
}

/** Extracts item lines: "name ... 12.30" style rows before the total.
 *  Trailing tax flags (SR, *, T) that thermal printers append to item
 *  lines are tolerated. */
export function extractItems(text) {
  const lines = text.split('\n').map((l) => l.trim())
  const items = []
  // price, optionally followed by a tax flag (SR/SV/ST/ZR/ZRL/SST/T/*) at end of line
  const priceRe = /(\d+\.\d{2})(?:\s*(?:SR|SV|ST|ZR|ZRL|SST|T|\*{1,2}))?\s*$/i
  const skip =
    /total|sub|tax|gst|sst|service|change|cash|tender|card|rounding|balance|point|member|discount|saving|qty|amount/i
  for (const line of lines) {
    if (line.length < 4) continue
    const m = line.match(priceRe)
    if (!m) continue
    const name = line.replace(priceRe, '').replace(/[.*·•]+$/, '').trim()
    if (!name || skip.test(name)) continue
    if (name.length > 40) continue
    const price = parseFloat(m[1])
    if (!(price > 0)) continue
    items.push({ name: name.replace(/\s{2,}/g, ' '), price })
    if (items.length >= 15) break
  }
  return items
}

/**
 * Suggests a category from the merchant/items keywords. Returns the
 * matching keyword set name — the caller maps it to a categories row.
 */
const CATEGORY_KEYWORDS = [
  ['Food & Drinks', /mamak|nasi|kopi|mcd|mcdonald|starbucks|tealive|chatime|food|restaurant|cafe|restoran|warung|burger|kfc|pizza|sushi|ayam|mee|roti|drinks|tea|coffee/i],
  ['Transport', /shell|petronas|petron|grab|uber|lrt|ktm|rapid|bus|toll|touch\s*n\s*go|parking|fuel| petrol/i],
  ['Shopping', /uniqlo|zara|guar|watsons|aeon|shopee|lazada|mall|fashion|store|shop/i],
  ['Education', /book|mph|popular|stationery|tuition|course|exam/i],
  ['Entertainment', /cinema|tgv|gsc|netflix|game|karaoke|redbox|movie/i],
  ['Bills', /telekom|maxis|celcom|digi|u mobile|unifi|wifi|bill|electric|water|tnb/i],
  ['Health', /pharmacy|clinic|hospital|guardian|caring|vitamin|medicine/i],
]

export function suggestCategory(text) {
  for (const [name, re] of CATEGORY_KEYWORDS) {
    if (re.test(text)) return name
  }
  return 'Others'
}

/**
 * Full pipeline: image → structured suggestion (all fields editable).
 * Tries the AI Vision Edge Function first; falls back to local
 * Tesseract.js OCR when unavailable, offline, unauthenticated, or the
 * call fails.
 */
export async function extractReceipt(imageSource, onProgress) {
  let vision
  try {
    vision = await extractWithVision(imageSource, onProgress)
  } catch (err) {
    // Not deployed, offline, unauthenticated, invalid payload — fall back.
    console.warn('AI Vision scan unavailable, falling back to local OCR:', err?.message ?? err)
    vision = null
  }
  if (vision) return vision

  // Local fallback: 0-35% is preparation, 35-95% recognition, 100% done.
  reportProgress(onProgress, 0.05)
  const text = await readReceiptText(imageSource, onProgress)
  reportProgress(onProgress, 1)
  return {
    rawText: text,
    merchant: extractMerchant(text),
    total: extractTotal(text),
    date: extractDate(text),
    items: extractItems(text),
    suggestedCategory: suggestCategory(text),
    confidence: text.trim().length > 40 ? 80 : text.trim().length > 10 ? 55 : 30,
    source: 'local-ocr',
  }
}
