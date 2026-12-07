import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  extractTotal,
  extractDate,
  extractMerchant,
  extractItems,
  suggestCategory,
  extractReceipt,
} from '../services/receiptOcr'

// A realistic Malaysian mamak receipt (uppercased, spaced like thermal prints)
const MAMAK_TEXT = `RESTORAN MAMAK BAIDURI
NO 12, JALAN KAMPUNG
55100 KUALA LUMPUR
RECEIPT NO: 001234
--------------------------------
2X ROTI CANAI          3.60
1X TEH TARIK           2.50
1X NASI LEMAK          4.00
--------------------------------
SUBTOTAL              10.10
SST(6%)                0.61
TOTAL                  10.71
CASH                   20.00
CHANGE                  9.29
THANK YOU - TERIMA KASIH`

// Supermarket receipt with RM-prefixed totals
const SUPERMARKET_TEXT = `GIANT HYPERMARKET
RECEIPT: 88112
MAGGI MEE 5PK       RM4.99
100PLUS 500ML       RM2.20
BREAD GARDENIA      RM3.80
SUBTOTAL            RM10.99
DISCOUNT            RM0.50
GRAND TOTAL         RM10.49
TENDER CASH         RM20.00`

describe('extractTotal', () => {
  it('prefers the keyword TOTAL line over smaller item prices', () => {
    expect(extractTotal(MAMAK_TEXT)).toBe(10.71)
  })

  it('reads GRAND TOTAL and skips SUBTOTAL/DISCOUNT/TENDER', () => {
    expect(extractTotal(SUPERMARKET_TEXT)).toBe(10.49)
  })

  it('falls back to the largest RM amount when no keyword line exists', () => {
    const text = `SOME SHOP
ITEM A   RM3.00
ITEM B   RM9.50`
    expect(extractTotal(text)).toBe(9.5)
  })

  it('returns null for garbage text', () => {
    expect(extractTotal('nothing useful here')).toBeNull()
  })
})

describe('extractDate', () => {
  it('parses dd/mm/yyyy', () => {
    expect(extractDate('DATE: 05/12/2026')).toBe('2026-12-05T12:00')
  })
  it('parses dd-mm-yy with century expansion', () => {
    expect(extractDate('05-12-26')).toBe('2026-12-05T12:00')
  })
  it('parses yyyy-mm-dd', () => {
    expect(extractDate('2026-12-05')).toBe('2026-12-05T12:00')
  })
  it('returns null when no date-like token exists', () => {
    expect(extractDate('no date here')).toBeNull()
  })
  it('rejects impossible months', () => {
    expect(extractDate('05/13/2026')).toBeNull()
  })
})

describe('extractMerchant', () => {
  it('takes the first meaningful line', () => {
    expect(extractMerchant(MAMAK_TEXT)).toBe('RESTORAN MAMAK BAIDURI')
  })
  it('skips addresses, noise words and digit-leading lines', () => {
    const text = `55100 KUALA LUMPUR
RECEIPT
12/12/2026
GIANT HYPERMARKET`
    expect(extractMerchant(text)).toBe('GIANT HYPERMARKET')
  })
})

describe('extractItems', () => {
  it('pulls item rows with trailing prices', () => {
    const items = extractItems(MAMAK_TEXT)
    expect(items).toEqual([
      { name: '2X ROTI CANAI', price: 3.6 },
      { name: '1X TEH TARIK', price: 2.5 },
      { name: '1X NASI LEMAK', price: 4.0 },
    ])
  })
  it('excludes subtotal/tax/cash lines', () => {
    const items = extractItems(SUPERMARKET_TEXT)
    const names = items.map((i) => i.name).join(' ')
    expect(names).not.toMatch(/SUBTOTAL|GRAND|TENDER|DISCOUNT/i)
    expect(items.length).toBe(3)
  })
})

describe('suggestCategory', () => {
  it('suggests Food & Drinks for mamak text', () => {
    expect(suggestCategory(MAMAK_TEXT)).toBe('Food & Drinks')
  })
  it('suggests Transport for petrol receipts', () => {
    expect(suggestCategory('PETRONAS STATION FUEL RON95 RM50')).toBe('Transport')
  })
  it('defaults to Others when nothing matches', () => {
    expect(suggestCategory('RANDOM WIDGET SUPPLY COMPANY')).toBe('Others')
  })
})

// ---------------------------------------------------------------------------
// Fixed parser edge cases
// ---------------------------------------------------------------------------

describe('extractTotal edge cases', () => {
  it('reads "Total: RM12.50"', () => {
    expect(extractTotal('Total: RM12.50')).toBe(12.5)
  })
  it('takes the last decimal amount on "TOTAL 2 ITEMS RM 18.50"', () => {
    expect(extractTotal('TOTAL 2 ITEMS RM 18.50')).toBe(18.5)
  })
})

describe('extractMerchant edge cases', () => {
  it('keeps Malaysian business headers containing SDN BHD', () => {
    expect(extractMerchant('RESTORAN ABC SDN BHD\nJALAN 12')).toBe(
      'RESTORAN ABC SDN BHD'
    )
  })
})

describe('extractItems edge cases', () => {
  it('accepts trailing tax flags like "12.50 SR" and strips them from the name', () => {
    const items = extractItems('NASI LEMAK        12.50 SR')
    expect(items).toEqual([{ name: 'NASI LEMAK', price: 12.5 }])
  })
  it('accepts a bare "*" tax flag', () => {
    const items = extractItems('TEH O AIS         2.10 *')
    expect(items).toEqual([{ name: 'TEH O AIS', price: 2.1 }])
  })
  it('accepts trailing "ST" tax codes like "4.00 ST"', () => {
    const items = extractItems('KOPI AIS          4.00 ST')
    expect(items).toEqual([{ name: 'KOPI AIS', price: 4.0 }])
  })
})

describe('extractDate edge cases', () => {
  it('parses month-name dates like "05 DEC 2026"', () => {
    expect(extractDate('05 DEC 2026')).toBe('2026-12-05T12:00')
  })
  it('parses "15 SEPTEMBER 25" with century expansion', () => {
    expect(extractDate('15 SEPTEMBER 25')).toBe('2025-09-15T12:00')
  })
})

// ---------------------------------------------------------------------------
// AI Vision Edge Function pipeline + automatic local fallback
// ---------------------------------------------------------------------------

const invokeMock = vi.hoisted(() => vi.fn())
vi.mock('../lib/supabaseClient', () => ({
  supabase: { functions: { invoke: invokeMock } },
}))

// jsdom has no usable canvas; skip real compression in this suite.
vi.mock('../utils/compressImage', async (importOriginal) => ({
  ...(await importOriginal()),
  compressImage: vi.fn(async (file) => file),
}))

// Stub Tesseract so the fallback path is instant and deterministic.
vi.mock('tesseract.js', () => ({
  createWorker: vi.fn(async () => ({
    recognize: vi.fn(async () => ({
      data: { text: 'RESTORAN MAMAK BAIDURI\nTOTAL 15.90\n' },
    })),
  })),
}))

const VISION_RESULT = {
  merchant: 'Restoran Nasi Kandar Pulau',
  total: 18.5,
  date: '2026-03-01T12:00',
  items: [{ name: 'Nasi kandar ayam', price: 18.5 }],
  suggestedCategory: 'Food & Drinks',
  confidence: 95,
}

function receiptFile() {
  return new File(['jpeg-bytes'], 'receipt.jpg', { type: 'image/jpeg' })
}

describe('extractReceipt pipeline', () => {
  beforeEach(() => {
    invokeMock.mockReset()
  })

  it('uses AI Vision when the Edge Function returns a structured extraction', async () => {
    invokeMock.mockResolvedValue({ data: { ...VISION_RESULT, source: 'ai-vision' }, error: null })
    const onProgress = vi.fn()

    const result = await extractReceipt(receiptFile(), onProgress)

    expect(invokeMock).toHaveBeenCalledWith(
      'scan-receipt',
      expect.objectContaining({
        body: { imageBase64: expect.any(String), mimeType: 'image/jpeg' },
      })
    )
    expect(result).toEqual({ ...VISION_RESULT, rawText: '', source: 'ai-vision' })
    expect(onProgress).toHaveBeenCalledWith(1)
  })

  it('falls back to local OCR when the Edge Function errors', async () => {
    invokeMock.mockResolvedValue({ data: null, error: { message: 'Function not found' } })

    const result = await extractReceipt(receiptFile())

    expect(result.merchant).toBe('RESTORAN MAMAK BAIDURI')
    expect(result.total).toBe(15.9)
    // Heuristic parser confidence, not the AI one
    expect(result.confidence).toBe(55)
    expect(result.source).toBe('local-ocr')
  })

  it('falls back when the Edge Function is unavailable (throws)', async () => {
    invokeMock.mockRejectedValue(new TypeError('Failed to fetch'))

    const result = await extractReceipt(receiptFile())
    expect(result.total).toBe(15.9)
    expect(result.merchant).toBe('RESTORAN MAMAK BAIDURI')
    expect(result.source).toBe('local-ocr')
  })

  it('falls back when the Edge Function returns unusable data', async () => {
    invokeMock.mockResolvedValue({ data: { merchant: null, total: null, items: [] }, error: null })

    const result = await extractReceipt(receiptFile())
    expect(result.total).toBe(15.9)
  })
})
