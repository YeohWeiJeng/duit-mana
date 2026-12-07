import { supabase } from '../lib/supabaseClient'

/**
 * transactionPhotoService — multi-photo support for personal
 * transactions. Photos live in the PRIVATE `expense-photos` bucket
 * under `<user_id>/<timestamp>.<ext>` and are viewed via short-lived
 * signed URLs. Metadata rows live in `transaction_photos` (migration
 * 025); the storage files themselves must be deleted separately.
 */

const BUCKET = 'expense-photos'

/** Uploads one photo and records its metadata row. Returns the row. */
export async function addTransactionPhoto(transactionId, file, userId) {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? 'jpg'
  const path = `${userId}/${Date.now()}-${Math.floor(Math.random() * 1000)}.${ext}`
  const { error: upErr } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false })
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

/** All photos for a transaction, oldest first. */
export async function getTransactionPhotos(transactionId) {
  const { data, error } = await supabase
    .from('transaction_photos')
    .select('id, storage_path, created_at')
    .eq('transaction_id', transactionId)
    .order('created_at', { ascending: true })
  if (error) throw error
  return data ?? []
}

/** Short-lived signed URL for one photo path. */
export async function getTransactionPhotoUrl(path) {
  if (!path) return null
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(path, 60 * 60)
  if (error) return null
  return data?.signedUrl ?? null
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
