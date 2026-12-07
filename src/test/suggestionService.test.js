import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    from: vi.fn(() => {
      const data = [
        { title: 'Mamak lunch', merchant: 'Warung Ali', items: [{ name: 'Teh tarik', price: 2 }], transaction_date: '2026-12-01T10:00:00Z' },
        { title: 'Mamak lunch', merchant: null, items: [{ name: 'Teh tarik', price: 2.5 }, { name: 'Roti canai', price: 1.5 }], transaction_date: '2026-12-05T10:00:00Z' },
        { title: 'Mamak dinner', merchant: 'Warung Ali', items: [], transaction_date: '2026-11-20T20:00:00Z' },
        { title: 'Grab to work', merchant: 'Grab', items: [{ name: 'Nasi lemak', price: 5 }], transaction_date: '2026-12-06T08:00:00Z' },
        { title: null, merchant: null, items: null, transaction_date: '2026-12-07T09:00:00Z' },
      ]
      const builder = {}
      for (const m of ['select', 'eq', 'order', 'limit']) builder[m] = vi.fn(() => builder)
      builder.then = (fn) => Promise.resolve({ data, error: null }).then(fn)
      builder.catch = (fn) => Promise.resolve({ data, error: null }).catch(fn)
      return builder
    }),
  },
}))

const { suggestTitles, suggestMerchants, suggestItems, clearSuggestionHistory } =
  await import('../services/suggestionService')

describe('suggestionService', () => {
  beforeEach(() => clearSuggestionHistory())

  it('ranks titles by frequency', async () => {
    const results = await suggestTitles('')
    expect(results[0].value).toBe('Mamak lunch')
    expect(results[0].count).toBe(2)
    expect(results.map((r) => r.value)).toContain('Mamak dinner')
    expect(results.map((r) => r.value)).toContain('Grab to work')
  })

  it('filters by case-insensitive substring', async () => {
    const results = await suggestTitles('mamak')
    expect(results.map((r) => r.value)).toEqual(['Mamak lunch', 'Mamak dinner'])
  })

  it('breaks frequency ties by most recent use', async () => {
    const results = await suggestMerchants('')
    // Warung Ali (count 2) first; 'Grab' has count 1.
    expect(results[0].value).toBe('Warung Ali')
    expect(results[0].count).toBe(2)
    expect(results.map((r) => r.value)).toEqual(['Warung Ali', 'Grab'])
  })

  it('counts each item occurrence across transactions and carries its price', async () => {
    const results = await suggestItems('teh')
    expect(results).toHaveLength(1)
    expect(results[0].value).toBe('Teh tarik')
    expect(results[0].count).toBe(2)
    // Price captured at first sighting in the (newest-first) history
    expect(results[0].price).toBe(2)
  })

  it('returns at most 6 suggestions', async () => {
    vi.resetModules()
    clearSuggestionHistory()
    vi.doMock('../lib/supabaseClient', () => ({
      supabase: {
        from: () => {
          const data = Array.from({ length: 10 }, (_, i) => ({
            title: `Thing ${i}`,
            merchant: null,
            items: [],
            transaction_date: '2026-12-01',
          }))
          const builder = {}
          for (const m of ['select', 'eq', 'order', 'limit']) builder[m] = vi.fn(() => builder)
          builder.then = (fn) => Promise.resolve({ data, error: null }).then(fn)
          builder.catch = (fn) => Promise.resolve({ data, error: null }).catch(fn)
          return builder
        },
      },
    }))
    const mod = await import('../services/suggestionService')
    mod.clearSuggestionHistory()
    const results = await mod.suggestTitles('')
    expect(results).toHaveLength(6)
  })
})
