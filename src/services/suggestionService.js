import { supabase } from '../lib/supabaseClient'

/**
 * suggestionService — frequency-based autofill suggestions for the
 * transaction form. Builds Title / Merchant / Item counts from the
 * user's own history (RLS scopes every row to the logged-in user) so
 * typing "Mamak" offers "Mamak lunch" they've logged 7 times before.
 *
 * Matches are case-insensitive substrings, ranked by frequency first
 * and most-recent-use second so "what I typed last time" wins ties.
 */

const MAX_SUGGESTIONS = 6

let historyCache = null

/** Fetches the user's history once per session (title, merchant, items). */
async function getHistory() {
  if (historyCache) return historyCache
  const { data, error } = await supabase
    .from('transactions')
    .select('title, merchant, items, transaction_date')
    .eq('status', 'active')
    .order('transaction_date', { ascending: false })
    .limit(500)
  if (error) throw error
  historyCache = data ?? []
  return historyCache
}

/** Test/after-save hook: clears the in-memory history cache. */
export function clearSuggestionHistory() {
  historyCache = null
}

/** Ranks matches: highest count first, then most recent use, then A-Z. */
function rankEntries(matches) {
  return [...matches.values()].sort(
    (a, b) =>
      b.count - a.count ||
      new Date(b.lastUsed) - new Date(a.lastUsed) ||
      a.value.localeCompare(b.value)
  )
}

/** Collects case-insensitive substring matches for a query over the
    field's values. Empty/whitespace query → most frequent overall. */
async function suggestField(field, query, extract) {
  const history = await getHistory()
  const counts = new Map() // normalized value -> { value, count, lastUsed }
  for (const row of history) {
    const raw = extract(row)
    const value = (raw ?? '').toString().trim()
    if (!value) continue
    const norm = value.toLowerCase()
    const existing = counts.get(norm)
    if (existing) {
      existing.count += 1
    } else {
      counts.set(norm, { value, count: 1, lastUsed: row.transaction_date })
    }
  }

  const needle = (query ?? '').trim().toLowerCase()
  const matches = [...counts.values()].filter((e) =>
    needle ? e.value.toLowerCase().includes(needle) : true
  )
  return rankEntries(matches).slice(0, MAX_SUGGESTIONS)
}

/** Title suggestions ranked by how often the user logged them before. */
export function suggestTitles(query) {
  return suggestField('title', query, (row) => row.title)
}

/** Merchant suggestions ranked by frequency. */
export function suggestMerchants(query) {
  return suggestField('merchant', query, (row) => row.merchant)
}

/** Item-name suggestions ranked by how often each item was bought.
    Each entry carries the most recently used price so picking one can
    also fill the item's price field. */
export async function suggestItems(query) {
  const history = await getHistory()
  const counts = new Map()
  for (const row of history) {
    for (const item of row.items ?? []) {
      const value = (item?.name ?? '').trim()
      if (!value) continue
      const norm = value.toLowerCase()
      const existing = counts.get(norm)
      if (existing) {
        existing.count += 1
      } else {
        counts.set(norm, {
          value,
          count: 1,
          lastUsed: row.transaction_date,
          price: Number.isFinite(Number(item?.price)) && item?.price != null
            ? Number(item.price)
            : null,
        })
      }
    }
  }
  const needle = (query ?? '').trim().toLowerCase()
  const matches = [...counts.values()].filter((e) =>
    needle ? e.value.toLowerCase().includes(needle) : true
  )
  return rankEntries(matches).slice(0, MAX_SUGGESTIONS)
}
