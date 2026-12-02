/**
 * Demo account store — module-level mutable state so opening-balance
 * edits on the Profile page update balances everywhere (Dashboard,
 * Profile) within the session. Seeds from accounts.json. The backend
 * phase replaces this with Supabase queries (owner-only UPDATE policy on
 * accounts — see DATABASE_CHANGES.md).
 */
import accountsSeed from './accounts.json'

let accounts = accountsSeed
const listeners = new Set()

export function getAccounts() {
  return accounts
}

export function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function notify() {
  for (const listener of listeners) listener(accounts)
}

export function updateAccount(accountId, { name, openingBalance }) {
  accounts = accounts.map((a) =>
    a.id === accountId ? { ...a, name, opening_balance: openingBalance } : a
  )
  notify()
  return accounts.find((a) => a.id === accountId)
}
