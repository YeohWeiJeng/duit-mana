import { supabase } from '../lib/supabaseClient'

/**
 * receiptStorage — uploads receipt images to Supabase Storage.
 * Requires a (private or public) bucket named `receipts` in the project.
 * Create it in Storage → New bucket, and allow authenticated users to
 * upload to their own folder path (receipts/<user_id>/...).
 */

const BUCKET = 'receipts'

export async function uploadReceipt(file, userId) {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? 'jpg'
  const path = `${userId}/${Date.now()}.${ext}`
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false })
  if (error) throw error
  return path // store the path; a signed URL is generated when displaying
}

/** Short-lived signed URL for displaying a stored receipt. */
export async function getReceiptUrl(path) {
  if (!path) return null
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(path, 60 * 60) // 1 hour
  if (error) return null
  return data?.signedUrl ?? null
}
