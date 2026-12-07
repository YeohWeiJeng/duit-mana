import { createWorker } from 'tesseract.js'

/**
 * receiptOcr — real receipt text extraction using Tesseract.js, running
 * entirely in the browser (no API key, no server cost). The raw text is
 * parsed with heuristics tuned for Malaysian receipts; every extracted
 * field is a *suggestion* the user confirms/edits before saving.
 */

/**
 * Runs OCR on an image file/blob and returns the raw text.
 * `onProgress` receives 0..1.
 */
export async function readReceiptText(imageSource, onProgress) {
  const worker = await createWorker('eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text' && onProgress) {
        onProgress(m.progress)
      }
    },
  })
  try {
    const { data } = await worker.recognize(imageSource)
    return data.text ?? ''
  } finally {
    await worker.terminate()
  }
}

/**
 * Extracts the total amount — the hardest field. Strategies, in order:
 * 1. Lines containing TOTAL/AMOUNT DUE/GRAND TOTAL/BALANCE (excluding
 *    SUBTOTAL and lines that merely mention "total" elsewhere).
 * 2. The largest RM-prefixed number on the receipt.
 * 3. The largest standalone decimal number.
 */
export function extractTotal(text) {
  const lines = text.split('\n').map((l) => l.trim())
  const num = (s) => {
    const m = s.replace(/,/g, '').match(/(\d+\.\d{2}|\d+)/)
    return m ? parseFloat(m[1]) : null
  }

  const totalKeywords =
    /^(.*?(?:GRAND\s*TOTAL|TOTAL\s*DUE|AMOUNT\s*DUE|TOTAL\s*AMOUNT|^TOTAL|TOTAL:|TOTAL\b)(?!\w).*?)$/
  const skipWords = /SUB\s*TOTAL|SUBTOTAL|TENDER|CASH|CHANGE|CARD|POINTS|SAVING|DISCOUNT|BALANCE\s*BF/i

  // 1. keyword lines (prefer ones with RM or a decimal amount)
  for (const line of lines) {
    if (totalKeywords.test(line) && !skipWords.test(line)) {
      const value = num(line)
      if (value != null && value > 0) return value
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
    const v = num(line)
    if (v != null && (best === null || v > best)) best = v
  }
  return best
}

/** Extracts the receipt date (supports dd/mm/yyyy, dd-mm-yy, yyyy-mm-dd). */
export function extractDate(text) {
  const m = text.match(
    /(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})|(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})/
  )
  if (!m) return null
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
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const d = new Date(year, month - 1, day, 12, 0, 0)
  if (Number.isNaN(d.getTime())) return null
  // datetime-local format used by the form
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T12:00`
}

/**
 * Extracts the merchant — the first meaningful line of the receipt that
 * isn't noise (phone numbers, addresses, "RECEIPT"/"INVOICE" headers).
 */
export function extractMerchant(text) {
  const noise =
    /^[\s\d\-+()]+$|receipt|invoice|tax|gst|sst|member|welcome|thank|terima|kasih|www\.|\.com|sdn|bhd|tel:|fax:/i
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (line.length < 3) continue
    if (noise.test(line)) continue
    if (/^\d/.test(line)) continue
    return line.slice(0, 60)
  }
  return null
}

/** Extracts item lines: "name ... 12.30" style rows before the total. */
export function extractItems(text) {
  const lines = text.split('\n').map((l) => l.trim())
  const items = []
  const priceRe = /(\d+\.\d{2})\s*$/
  const skip =
    /total|sub|tax|gst|sst|service|change|cash|tender|card|rounding|balance|point|member|discount|saving|qty|amount/i
  for (const line of lines) {
    if (line.length < 4) continue
    const m = line.match(priceRe)
    if (!m) continue
    const name = line.replace(priceRe, '').replace(/[.*·•]+$/, '').trim()
    if (!name || skip.test(name)) continue
    if (name.length > 40) continue
    items.push({ name: name.replace(/\s{2,}/g, ' '), price: parseFloat(m[1]) })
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

/** Full pipeline: image → structured suggestion (all fields editable). */
export async function extractReceipt(imageSource, onProgress) {
  const text = await readReceiptText(imageSource, onProgress)
  return {
    rawText: text,
    merchant: extractMerchant(text),
    total: extractTotal(text),
    date: extractDate(text),
    items: extractItems(text),
    suggestedCategory: suggestCategory(text),
    confidence: text.trim().length > 40 ? 80 : text.trim().length > 10 ? 55 : 30,
  }
}
