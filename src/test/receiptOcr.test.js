import { describe, it, expect } from 'vitest'
import {
  extractTotal,
  extractDate,
  extractMerchant,
  extractItems,
  suggestCategory,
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
