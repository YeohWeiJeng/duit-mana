/**
 * Client-side image compression before upload.
 *
 * Resizes to a sensible display dimension and re-encodes as JPEG so big
 * camera photos don't upload multi-MB originals. Safe fallback: if the
 * environment can't decode or encode (HEIC sources, jsdom in tests,
 * missing canvas), the ORIGINAL File is returned untouched so uploads
 * never break.
 */

/** Presets matching each upload surface's display size. */
export const COMPRESSION_PRESETS = {
  photo: { maxWidth: 1280, quality: 0.8 },
  avatar: { maxWidth: 256, quality: 0.82 },
}

async function decodeToBitmap(file) {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file)
  }
  // Older browsers: decode via an <img> element. Guarded with a timeout
  // because some environments (jsdom) never fire load OR error.
  const objectUrl = URL.createObjectURL(file)
  try {
    const img = new Image()
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Image decode timed out.')), 2000)
      img.onload = () => {
        clearTimeout(timer)
        resolve()
      }
      img.onerror = () => {
        clearTimeout(timer)
        reject(new Error('Image decode failed.'))
      }
      img.src = objectUrl
    })
    if (typeof img.decode === 'function') await img.decode()
    return img
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

function blobToFile(blob, originalName) {
  const base = originalName.replace(/\.[^.]+$/, '')
  return new File([blob], `${base}.jpg`, { type: 'image/jpeg' })
}

/**
 * Compresses `file` to a JPEG no wider than `maxWidth` at `quality`.
 * Returns the original File when compression is impossible, unnecessary
 * (already small enough at native size), or the result would be larger
 * than the input.
 */
export async function compressImage(file, { maxWidth = 1280, quality = 0.8 } = {}) {
  try {
    if (typeof document === 'undefined') return file
    if (file.type === 'image/gif') return file // animation would be lost

    const source = await decodeToBitmap(file)
    const scale = Math.min(1, maxWidth / source.width)
    if (scale >= 1 && file.size < 200 * 1024) {
      // Already small and within display width — not worth re-encoding.
      return file
    }

    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(source.width * scale))
    canvas.height = Math.max(1, Math.round(source.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height)

    const blob = await new Promise((resolve, reject) => {
      try {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Encoding failed.'))),
          'image/jpeg',
          quality
        )
      } catch (err) {
        reject(err)
      }
    })
    if (!blob || blob.size >= file.size) return file
    return blobToFile(blob, file.name)
  } catch {
    // HEIC sources, jsdom, Safari quirks — upload the original instead.
    return file
  }
}
