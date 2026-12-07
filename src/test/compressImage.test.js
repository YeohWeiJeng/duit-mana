import { describe, it, expect, vi } from 'vitest'
import { compressImage, COMPRESSION_PRESETS } from '../utils/compressImage'

function makeFile(name = 'photo.jpg', size = 1024, type = 'image/jpeg') {
  const blob = new Blob([new Uint8Array(size)], { type })
  return new File([blob], name, { type })
}

describe('compressImage', () => {
  it('falls back to the original File when canvas is unavailable (jsdom)', async () => {
    const file = makeFile('snap.jpg', 5 * 1024 * 1024)
    const result = await compressImage(file, COMPRESSION_PRESETS.photo)
    expect(result).toBe(file)
  })

  it('falls back to the original File when decoding fails (HEIC)', async () => {
    const file = makeFile('photo.heic', 2 * 1024 * 1024, 'image/heic')
    // jsdom has no createImageBitmap and the <img> decode path fails on
    // garbage bytes — either way the original must come back untouched.
    const result = await compressImage(file, COMPRESSION_PRESETS.photo)
    expect(result).toBe(file)
  })

  it('compresses through a stubbed canvas pipeline', async () => {
    const original = HTMLCanvasElement.prototype.getContext
    const drawImage = vi.fn()
    const toBlob = function (cb) {
      cb(new Blob([new Uint8Array(500)], { type: 'image/jpeg' }))
    }
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({ drawImage }))
    HTMLCanvasElement.prototype.toBlob = toBlob
    window.createImageBitmap = vi.fn(async () => ({ width: 4000, height: 3000 }))
    try {
      const file = makeFile('big.jpg', 2 * 1024 * 1024)
      const result = await compressImage(file, { maxWidth: 1280, quality: 0.8 })
      expect(result).not.toBe(file)
      expect(result.name).toBe('big.jpg')
      expect(result.type).toBe('image/jpeg')
      expect(drawImage).toHaveBeenCalledOnce()
    } finally {
      HTMLCanvasElement.prototype.getContext = original
      delete window.createImageBitmap
      delete HTMLCanvasElement.prototype.toBlob
    }
  })

  it('returns the original when the encoded blob is larger than the input', async () => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      drawImage: vi.fn(),
    }))
    HTMLCanvasElement.prototype.toBlob = function (cb) {
      cb(new Blob([new Uint8Array(9999)], { type: 'image/jpeg' }))
    }
    window.createImageBitmap = vi.fn(async () => ({ width: 800, height: 600 }))
    try {
      const file = makeFile('tiny.jpg', 100)
      expect(await compressImage(file)).toBe(file)
    } finally {
      HTMLCanvasElement.prototype.getContext = original
      delete window.createImageBitmap
      delete HTMLCanvasElement.prototype.toBlob
    }
  })
})
