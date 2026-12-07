/**
 * In-memory cache for Supabase Storage signed URLs.
 *
 * Signing a URL mints a fresh `?token=…` every call, so per-render calls
 * bypass the browser's HTTP image cache even for the same object. This
 * module caches `bucket:path -> signedUrl` with a TTL safely shorter than
 * Supabase's 1-hour signed-URL expiry, and deduplicates concurrent
 * in-flight requests for the same key so N components mounting at once
 * still cause only one signing round-trip.
 */

const TTL_MS = 50 * 60 * 1000 // 50 min < Supabase's 1-hour expiry

/** @type {Map<string, { url: string, expiresAt: number }>} */
const cache = new Map()
/** @type {Map<string, Promise<string|null>>} */
const inflight = new Map()

function key(bucket, path) {
  return `${bucket}:${path}`
}

function getFresh(bucket, path) {
  const hit = cache.get(key(bucket, path))
  if (!hit) return null
  if (Date.now() >= hit.expiresAt) {
    cache.delete(key(bucket, path))
    return null
  }
  return hit.url
}

/**
 * Returns the cached signed URL for `bucket:path`, signing via `signer`
 * (an async `(path) => url|null`) only on a cache miss. Concurrent calls
 * for the same key share one in-flight promise.
 */
export async function getSignedUrl(bucket, path, signer) {
  if (!path) return null
  const fresh = getFresh(bucket, path)
  if (fresh) return fresh

  const k = key(bucket, path)
  const existing = inflight.get(k)
  if (existing) return existing

  const promise = (async () => {
    try {
      const url = await signer(path)
      if (url) {
        cache.set(k, { url, expiresAt: Date.now() + TTL_MS })
      }
      return url ?? null
    } finally {
      inflight.delete(k)
    }
  })()
  inflight.set(k, promise)
  return promise
}

/**
 * Populates the cache for many paths in ONE signing round-trip.
 * `batchSigner` is an async `(paths[]) => Map<path, url|null>` (typically
 * backed by Supabase's `createSignedUrls`). Returns a Map of every
 * requested path to its signed URL (cached or freshly signed).
 */
export async function warmSignedUrls(bucket, paths, batchSigner) {
  const unique = [...new Set(paths.filter(Boolean))]
  const result = new Map(unique.map((p) => [p, getFresh(bucket, p)]))
  const missing = unique.filter((p) => !result.get(p))
  if (missing.length > 0) {
    const signed = await batchSigner(missing)
    for (const p of missing) {
      const url = signed.get(p) ?? null
      if (url) {
        cache.set(key(bucket, p), { url, expiresAt: Date.now() + TTL_MS })
      }
      result.set(p, url)
    }
  }
  return result
}

/** Drops the cached URL for `bucket:path` (call after replace/delete). */
export function invalidateSignedUrl(bucket, path) {
  if (!path) return
  cache.delete(key(bucket, path))
}

/** Test/helper: empties the whole cache. */
export function clearSignedUrlCache() {
  cache.clear()
  inflight.clear()
}
