import '@testing-library/jest-dom/vitest'
import { afterEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

// jsdom doesn't implement matchMedia — components use it for responsive
// behavior (e.g. table page sizes).
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
})

// Unmount and clear the DOM after every test so queries in one test can
// never see another test's rendered output.
afterEach(() => {
  cleanup()
})

// ---------------------------------------------------------------------------
// Generic Supabase query-builder mock. The real pages call supabase.from(...)
// chains; tests that don't care about data get empty results instead of
// crashes. Individual tests can override with vi.mock as before.
// ---------------------------------------------------------------------------
function makeQueryMock() {
  const promise = Promise.resolve({ data: [], error: null })
  const builder = {}
  const chain = [
    'select', 'insert', 'update', 'upsert', 'delete',
    'eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike',
    'is', 'in', 'contains', 'order', 'limit', 'range', 'single',
    'maybeSingle', 'textSearch', 'or', 'not', 'match', 'returns',
  ]
  for (const method of chain) {
    builder[method] = vi.fn(() => builder)
  }
  builder.then = promise.then.bind(promise)
  builder.catch = promise.catch.bind(promise)
  builder.finally = promise.finally.bind(promise)
  return builder
}

vi.mock('../lib/supabaseClient', () => {
  return {
    supabase: {
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
        onAuthStateChange: vi.fn(() => ({
          data: { subscription: { unsubscribe: vi.fn() } },
        })),
        signOut: vi.fn().mockResolvedValue({ error: null }),
        signInWithPassword: vi.fn(),
        signUp: vi.fn(),
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'test-user-id' } },
        }),
      },
      from: vi.fn(() => makeQueryMock()),
      storage: {
        from: vi.fn(() => ({
          upload: vi.fn().mockResolvedValue({ data: {}, error: null }),
          getPublicUrl: vi.fn(() => ({ data: { publicUrl: '' } })),
          remove: vi.fn().mockResolvedValue({ data: [], error: null }),
          download: vi.fn().mockResolvedValue({ data: null, error: null }),
          createSignedUrl: vi.fn(async (path) => ({
            data: { signedUrl: path ? `https://signed.example/${path}` : null },
            error: null,
          })),
          createSignedUrls: vi.fn(async (paths = []) => ({
            data: paths.map((path) => ({
              path,
              signedUrl: `https://signed.example/${path}`,
            })),
            error: null,
          })),
        })),
      },
    },
  }
})
