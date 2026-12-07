import { supabase } from '../lib/supabaseClient'

/**
 * expensePhotoService — upload/view/delete for personal-transaction
 * photos. Stored in the PRIVATE `expense-photos` bucket under
 * `<user_id>/<timestamp>.<ext>`; viewed via short-lived signed URLs so
 * only the owner can ever see them.
 */

const BUCKET = 'expense-photos'

/** Uploads a photo and returns the storage path. */
export async function uploadExpensePhoto(file, userId) {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? 'jpg'
  const path = `${userId}/${Date.now()}.${ext}`
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false })
  if (error) throw error
  return path
}

/** Short-lived signed URL for displaying an expense photo. */
export async function getExpensePhotoUrl(path) {
  if (!path) return null
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(path, 60 * 60) // 1 hour
  if (error) return null
  return data?.signedUrl ?? null
}

/** Deletes a photo from storage. Best-effort — failures are non-fatal. */
export async function deleteExpensePhoto(path) {
  if (!path) return
  const { error } = await supabase.storage.from(BUCKET).remove([path])
  if (error) throw error
}
