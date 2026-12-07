/**
 * Contract tests for the REAL socialService — only `supabaseClient` is
 * mocked (never socialService itself), so any drift between what the
 * pages pass (camelCase `imageUrl`) and what the service sends to
 * Supabase / returns to the pages (snake_case `image_url`) fails here
 * immediately. This is the safety net that would have caught the
 * getFeedPosts select-string drift bug (inline select missed image_url).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

// Shared mutable state between the mock factory and the tests. The
// factory re-reads `current` on every builder call, so tests can queue
// different responses per query by swapping `current` inside onFrom.
const calls = { select: [], write: [], onFrom: null }

// A chainable PostgREST mock: every builder method returns itself and
// the terminal await resolves with the queued response for that call.
function makeBuilder() {
  const response = calls.onFrom ? calls.onFrom() : { data: null, error: null }
  const handler = {
    get(target, prop) {
      if (prop === 'then' || prop === 'catch') return target[prop]
      return (...args) => {
        if (prop === 'select') calls.select.push(args[0])
        if (['insert', 'update'].includes(prop)) calls.write.push(args[0])
        return new Proxy({ then: (res) => Promise.resolve({ ...response }).then(res) }, handler)
      }
    },
  }
  return new Proxy(
    { then: (res) => Promise.resolve({ ...response }).then(res) },
    handler
  )
}

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    from: vi.fn(() => makeBuilder()),
    storage: {
      from: vi.fn(() => ({
        upload: vi.fn(() => makeBuilder()),
        getPublicUrl: vi.fn(() => ({
          data: {
            publicUrl:
              'https://example.supabase.co/storage/v1/object/public/post-images/u1/file.jpg',
          },
        })),
        remove: vi.fn(() => Promise.resolve({ data: [], error: null })),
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
}))

import { createPost, updatePost, getFeedPosts, searchUsers } from '../services/socialService'

// Standard post row shape the DB returns (snake_case, as PostgREST does)
function postRow(overrides = {}) {
  return {
    id: 'p1',
    author_id: 'u1',
    content: 'hi',
    transaction_id: null,
    hide_amount: false,
    like_count: 0,
    comment_count: 0,
    created_at: '2026-01-01T00:00:00Z',
    image_url: null,
    transaction: null,
    ...overrides,
  }
}

beforeEach(() => {
  calls.select = []
  calls.write = []
})

describe('socialService <-> page contract (real service, mocked client)', () => {
  it('createPost maps the page-level imageUrl param to the image_url column', async () => {
    const responses = [
      { data: postRow({ image_url: 'https://x/y.jpg' }), error: null }, // insert.select
      { data: null, error: null }, // post_photos gallery insert
      { data: [{ id: 'u1', full_name: 'Me', avatar_url: null }], error: null }, // profiles
    ]
    calls.onFrom = () => responses.shift() ?? { data: null, error: null }

    const { data, error } = await createPost('u1', {
      content: 'hi',
      transactionId: null,
      hideAmount: false,
      imageUrl: 'https://x/y.jpg',
    })

    expect(error).toBeNull()
    // The insert payload used the snake_case column name
    expect(calls.write[0]).toMatchObject({ image_url: 'https://x/y.jpg' })
    // The returned display object uses image_url too
    expect(data.image_url).toBe('https://x/y.jpg')
  })

  it('updatePost maps imageUrl → image_url in the patch, tri-state', async () => {
    const responses = [
      { data: postRow({ image_url: 'https://x/z.jpg' }), error: null },
      { data: [{ id: 'u1', full_name: 'Me', avatar_url: null }], error: null },
      { data: postRow({ image_url: null }), error: null },
      { data: [{ id: 'u1', full_name: 'Me', avatar_url: null }], error: null },
    ]
    calls.onFrom = () => responses.shift() ?? { data: null, error: null }

    await updatePost('p1', 'u1', {
      content: 'hi', transactionId: null, hideAmount: false, imageUrl: 'https://x/z.jpg',
    })
    expect(calls.write[0]).toMatchObject({ image_url: 'https://x/z.jpg' })

    // Tri-state: undefined leaves the column out of the patch entirely
    await updatePost('p1', 'u1', { content: 'hi', transactionId: null, hideAmount: false })
    expect(calls.write[1]).not.toHaveProperty('image_url')
  })

  it('getFeedPosts selects image_url (the regression: inline select once missed it)', async () => {
    const responses = [
      { data: [{ friend_id: 'u2' }], error: null }, // friends
      { data: [postRow({ id: 'p1', image_url: 'https://x/pic.jpg', content: 'with photo' })], error: null }, // posts
      { data: [{ id: 'u1', full_name: 'Me', avatar_url: null }], error: null }, // profiles
      { data: [], error: null }, // post_likes
    ]
    calls.onFrom = () => responses.shift() ?? { data: [], error: null }

    const { data, error } = await getFeedPosts('u1')
    expect(error).toBeNull()

    // SOME select in the chain must contain image_url — this is the
    // exact line that failed before the fix (getFeedPosts used an inline
    // copy of the column list that missed image_url).
    expect(calls.select.some((s) => typeof s === 'string' && s.includes('image_url'))).toBe(true)
    // And the mapped display row carries it through
    expect(data[0].image_url).toBe('https://x/pic.jpg')
  })

  it('searchUsers handles null avatar_url alongside storage paths without throwing', async () => {
    const responses = [
      {
        data: [
          { id: 'u2', full_name: 'Ben', avatar_url: null },
          { id: 'u3', full_name: 'Cika', avatar_url: 'u3/avatar.jpg' },
          { id: 'u4', full_name: 'Dan', avatar_url: 'https://cdn.example/dan.jpg' },
        ],
        error: null,
      },
    ]
    calls.onFrom = () => responses.shift() ?? { data: [], error: null }

    const { data, error } = await searchUsers('a', 'u1')
    expect(error).toBeNull()
    expect(data).toEqual([
      { id: 'u2', full_name: 'Ben', avatar_url: null },
      { id: 'u3', full_name: 'Cika', avatar_url: 'https://signed.example/u3/avatar.jpg' },
      { id: 'u4', full_name: 'Dan', avatar_url: 'https://cdn.example/dan.jpg' },
    ])
  })
})
