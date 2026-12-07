import { supabase } from '../lib/supabaseClient'
import { compressImage, COMPRESSION_PRESETS } from '../utils/compressImage'
import { getSignedUrl, invalidateSignedUrl } from '../utils/signedUrlCache'

/**
 * profileService — avatar upload/view and profile updates for the
 * logged-in user. Avatars live in the PRIVATE `avatars` bucket under
 * `<user_id>/<uuid>.<ext>` and are displayed via short-lived signed
 * URLs (migration 028).
 */

const BUCKET = 'avatars'

/** App defaults for profiles.preferences — missing/stale keys resolve to
    these so every consumer can read prefs without null checks. */
export const DEFAULT_PREFERENCES = {
  default_account_id: null,
  monthly_budget: null,
  default_expenses_period: 'all',
  discreet_mode: false,
  private_amounts_by_default: false,
  notify_social: true,
  notify_budget: true,
}

/** Merges a profile row's stored preferences over the defaults.
    Safe when profile or preferences is null (fresh session, tests). */
export function getPreferences(profile) {
  return { ...DEFAULT_PREFERENCES, ...(profile?.preferences ?? {}) }
}

/**
 * Uploads an avatar (replacing any previous one), updates
 * profiles.avatar_url, and returns the new storage path.
 * Upsert-style: the old file is deleted best-effort after a successful
 * upload so the bucket doesn't accumulate orphans.
 */
export async function uploadAvatar(file, userId, previousPath = null) {
  if (!file) throw new Error('Missing image file.')
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Photo must be 5 MB or smaller.')
  }
  const isImage =
    (file.type && file.type.startsWith('image/')) ||
    ['heic', 'heif'].includes((file.name.split('.').pop() || '').toLowerCase())
  if (!isImage) {
    throw new Error('Please choose an image file (JPG, PNG or WebP).')
  }

  const compressed = await compressImage(file, COMPRESSION_PRESETS.avatar)
  const ext = (compressed.name.split('.').pop() || '').toLowerCase() || 'jpg'
  const stillHeic = ['heic', 'heif'].includes(ext)
  const path = `${userId}/${crypto.randomUUID()}.${ext}`

  // Empty file.type (common for HEIC picks the browser can't decode,
  // so compressImage returns the original file) must still be sent as
  // an image MIME type or the storage layer may reject/serve it wrong.
  const { error: upErr } = await supabase.storage
    .from(BUCKET)
    .upload(path, compressed, {
      contentType: compressed.type || (stillHeic ? 'image/heic' : 'image/jpeg'),
      upsert: false,
    })
  if (upErr) throw upErr

  const { error: dbErr } = await supabase
    .from('profiles')
    .update({ avatar_url: path })
    .eq('id', userId)
  if (dbErr) throw dbErr

  // Best-effort cleanup of the replaced file
  if (previousPath) {
    await supabase.storage.from(BUCKET).remove([previousPath]).catch?.(() => {})
    invalidateSignedUrl(BUCKET, previousPath)
  }
  return path
}

/** Short-lived signed URL for displaying an avatar (cache-backed, so
    route changes reuse the browser's image cache). */
export async function getAvatarUrl(path) {
  if (!path) return null
  return getSignedUrl(BUCKET, path, async (p) => {
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(p, 60 * 60)
    if (error) return null
    return data?.signedUrl ?? null
  })
}

/** Removes the stored avatar file and clears profiles.avatar_url. */
export async function deleteAvatar(userId, path) {
  if (!path) return
  const { error } = await supabase.storage.from(BUCKET).remove([path])
  if (error) throw error
  const { error: dbErr } = await supabase
    .from('profiles')
    .update({ avatar_url: null })
    .eq('id', userId)
  if (dbErr) throw dbErr
  invalidateSignedUrl(BUCKET, path)
}

/** Updates the user's display name in profiles. */
export async function updateProfileName(userId, name) {
  const { data, error } = await supabase
    .from('profiles')
    .update({ full_name: name.trim().slice(0, 80) })
    .eq('id', userId)
    .select('id, full_name, avatar_url')
    .single()
  if (error) throw error
  return data
}

/**
 * Persists the user's app preferences into profiles.preferences (jsonb).
 * `preferences` is a partial patch — merged over the existing stored
 * preferences so unrelated keys survive an update. Returns the merged
 * preferences object as stored in the database.
 */
export async function updatePreferences(userId, preferences) {
  const { data: current, error: fetchErr } = await supabase
    .from('profiles')
    .select('preferences')
    .eq('id', userId)
    .single()
  if (fetchErr) throw fetchErr

  const merged = { ...(current?.preferences ?? {}), ...preferences }

  const { error } = await supabase
    .from('profiles')
    .update({ preferences: merged })
    .eq('id', userId)
  if (error) throw error
  return merged
}
