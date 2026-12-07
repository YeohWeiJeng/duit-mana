import { supabase } from '../lib/supabaseClient'
import { compressImage, COMPRESSION_PRESETS } from '../utils/compressImage'
import {
  getSignedUrl,
  warmSignedUrls,
  invalidateSignedUrl,
} from '../utils/signedUrlCache'

/**
 * transactionPhotoService — multi-photo support for personal
 * transactions. Photos live in the PRIVATE `expense-photos` bucket
 * under `<user_id>/<timestamp>.<ext>` and are viewed via short-lived
 * signed URLs. Metadata rows live in `transaction_photos` (migration
 * 025); the storage files themselves must be deleted separately.
 */

const BUCKET = 'expense-photos'

/** Uploads one photo and records its metadata row. Returns the row.
    The image is compressed/resized client-side before it ever hits the
    network; the original File is uploaded untouched when compression
    isn't possible (HEIC, test environments). */
export async function addTransactionPhoto(transactionId, file, userId) {
  const compressed = await compressImage(file, COMPRESSION_PRESETS.photo)
  const ext = compressed.name.split('.').pop()?.toLowerCase() ?? 'jpg'
  const path = `${userId}/${Date.now()}-${Math.floor(Math.random() * 1000)}.${ext}`
  const { error: upErr } = await supabase.storage
    .from(BUCKET)
    .upload(path, compressed, { contentType: compressed.type, upsert: false })
  if (upErr) throw upErr

  const { data, error } = await supabase
    .from('transaction_photos')
    .insert({
      transaction_id: transactionId,
      user_id: userId,
      storage_path: path,
    })
    .select('id, transaction_id, storage_path, created_at')
    .single()
  if (error) throw error
  return data
}

/** All photos for a transaction, oldest first. Warms the signed-URL
    cache in one batch call so expanding a row loads every thumbnail in
    parallel without per-image signing round-trips. */
export async function getTransactionPhotos(transactionId) {
  const { data, error } = await supabase
    .from('transaction_photos')
    .select('id, storage_path, created_at')
    .eq('transaction_id', transactionId)
    .order('created_at', { ascending: true })
  if (error) throw error
  const rows = data ?? []
  if (rows.length > 0) {
    await warmTransactionPhotoUrls(rows.map((r) => r.storage_path)).catch(() => {})
  }
  return rows
}

/** Batch-signs expense-photos paths into the signed-URL cache in ONE
    createSignedUrls call. Returns a Map { path -> signedUrl|null }. */
export async function warmTransactionPhotoUrls(paths) {
  return warmSignedUrls(BUCKET, paths, async (missing) => {
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrls(missing, 60 * 60)
    const map = new Map()
    if (!error) {
      for (const item of data ?? []) map.set(item.path, item.signedUrl ?? null)
    }
    return map
  })
}

/** Short-lived signed URL for one photo path (cache-backed). */
export async function getTransactionPhotoUrl(path) {
  if (!path) return null
  return getSignedUrl(BUCKET, path, async (p) => {
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(p, 60 * 60)
    if (error) return null
    return data?.signedUrl ?? null
  })
}

/** Deletes one photo: both the storage file and its metadata row. */
export async function deleteTransactionPhoto(photoId) {
  const { data, error } = await supabase
    .from('transaction_photos')
    .select('storage_path')
    .eq('id', photoId)
    .single()
  if (error) throw error

  if (data?.storage_path) {
    await supabase.storage.from(BUCKET).remove([data.storage_path])
  }
  const { error: delErr } = await supabase
    .from('transaction_photos')
    .delete()
    .eq('id', photoId)
  if (delErr) throw delErr
  if (data?.storage_path) invalidateSignedUrl(BUCKET, data.storage_path)
}

/** Photo counts per transaction id for the given list of ids.
    Returns a Map { transactionId -> count }. Used by list views to
    decide which rows can expand, without N per-row queries. */
export async function getPhotoCounts(transactionIds) {
  if (!transactionIds || transactionIds.length === 0) return new Map()
  const { data, error } = await supabase
    .from('transaction_photos')
    .select('transaction_id')
    .in('transaction_id', transactionIds)
  if (error) throw error
  const counts = new Map()
  for (const row of data ?? []) {
    counts.set(row.transaction_id, (counts.get(row.transaction_id) ?? 0) + 1)
  }
  return counts
}

/**
 * Copies every attached photo of a transaction into the `post-images`
 * bucket so they can be shown on a community post. Downloads each
 * expense-photos file (owner read) and re-uploads it under the user's
 * post-images folder (owner write). Returns the public URLs of the copies.
 */
export async function copyTransactionPhotosToPost(transactionId, userId) {
  const rows = await getTransactionPhotos(transactionId)
  const copied = []
  for (const row of rows) {
    // Download the private source file
    const { data: blobRes, error: dlErr } = await supabase.storage
      .from('expense-photos')
      .download(row.storage_path)
    if (dlErr || !blobRes) continue

    // Upload to post-images under the user's folder. A UUID suffix
    // guarantees no filename collisions when several photos are copied
    // within the same millisecond.
    const ext = row.storage_path.split('.').pop()?.toLowerCase() ?? 'jpg'
    const uniqueId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.floor(Math.random() * 1e9)}`
    const destPath = `${userId}/${uniqueId}.${ext}`
    const { error: upErr } = await supabase.storage
      .from('post-images')
      .upload(destPath, blobRes, { contentType: blobRes.type, upsert: false })
    if (upErr) continue

    const { data: pub } = supabase.storage
      .from('post-images')
      .getPublicUrl(destPath)
    copied.push(pub?.publicUrl ?? null)
  }
  return copied.filter(Boolean)
}
