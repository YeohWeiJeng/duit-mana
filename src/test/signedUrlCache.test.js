import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  getSignedUrl,
  warmSignedUrls,
  invalidateSignedUrl,
  clearSignedUrlCache,
} from '../utils/signedUrlCache'

describe('signedUrlCache', () => {
  beforeEach(() => clearSignedUrlCache())

  it('hits the cache: the signer runs once for repeat calls', async () => {
    const signer = vi.fn(async () => 'https://signed.example/x?token=1')
    const first = await getSignedUrl('avatars', 'u1/a.jpg', signer)
    const second = await getSignedUrl('avatars', 'u1/a.jpg', signer)
    expect(first).toBe('https://signed.example/x?token=1')
    expect(second).toBe(first)
    expect(signer).toHaveBeenCalledTimes(1)
  })

  it('separates entries per bucket and path', async () => {
    const signer = vi.fn(async (p) => `https://signed/${p}`)
    await getSignedUrl('avatars', 'a.jpg', signer)
    await getSignedUrl('avatars', 'b.jpg', signer)
    await getSignedUrl('expense-photos', 'a.jpg', signer)
    expect(signer).toHaveBeenCalledTimes(3)
  })

  it('deduplicates concurrent in-flight requests for the same key', async () => {
    let resolveSigner
    const signer = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveSigner = () => resolve('https://signed/dup')
        })
    )
    const [a, b, c] = [
      getSignedUrl('avatars', 'dup.jpg', signer),
      getSignedUrl('avatars', 'dup.jpg', signer),
      getSignedUrl('avatars', 'dup.jpg', signer),
    ]
    resolveSigner()
    const results = await Promise.all([a, b, c])
    expect(results[0]).toBe('https://signed/dup')
    expect(results[1]).toBe(results[0])
    expect(results[2]).toBe(results[0])
    expect(signer).toHaveBeenCalledTimes(1)
  })

  it('invalidation forces a fresh signing round-trip', async () => {
    const signer = vi.fn(async () => `https://signed/${crypto.randomUUID()}`)
    const first = await getSignedUrl('avatars', 'gone.jpg', signer)
    invalidateSignedUrl('avatars', 'gone.jpg')
    const second = await getSignedUrl('avatars', 'gone.jpg', signer)
    expect(second).not.toBe(first)
    expect(signer).toHaveBeenCalledTimes(2)
  })

  it('expired entries are re-signed', async () => {
    const signer = vi.fn(async () => 'https://signed/exp')
    vi.useFakeTimers()
    vi.setSystemTime(0)
    await getSignedUrl('avatars', 'old.jpg', signer)
    // 51 minutes later — past the 50-minute TTL
    vi.setSystemTime(51 * 60 * 1000)
    await getSignedUrl('avatars', 'old.jpg', signer)
    vi.useRealTimers()
    expect(signer).toHaveBeenCalledTimes(2)
  })

  it('warmSignedUrls signs only the missing paths in one batch', async () => {
    const batchSigner = vi.fn(async (paths) =>
      new Map(paths.map((p) => [p, `https://signed/${p}`]))
    )
    // Pre-seed one path via a single-sign call
    await getSignedUrl('avatars', 'cached.jpg', async () => 'https://signed/cached.jpg')

    const result = await warmSignedUrls(
      'avatars',
      ['cached.jpg', 'fresh1.jpg', 'fresh2.jpg', 'fresh1.jpg'],
      batchSigner
    )
    expect(batchSigner).toHaveBeenCalledTimes(1)
    expect(batchSigner.mock.calls[0][0]).toEqual(['fresh1.jpg', 'fresh2.jpg'])
    expect(result.get('cached.jpg')).toBe('https://signed/cached.jpg')
    expect(result.get('fresh1.jpg')).toBe('https://signed/fresh1.jpg')

    // Now cached: a second warm makes no network call
    batchSigner.mockClear()
    await warmSignedUrls(
      'avatars',
      ['cached.jpg', 'fresh1.jpg'],
      batchSigner
    )
    expect(batchSigner).not.toHaveBeenCalled()
  })

  it('returns null without calling the signer for falsy paths', async () => {
    const signer = vi.fn()
    expect(await getSignedUrl('avatars', null, signer)).toBeNull()
    expect(signer).not.toHaveBeenCalled()
  })
})
