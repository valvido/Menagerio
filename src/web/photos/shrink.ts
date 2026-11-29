// Making a photo small enough to send.
import { fitWithin } from '../../domain/photos'

/** The longer side of a photo as it is sent: plenty to see a stain or an error code. */
const MAX_SIDE = 1600
const QUALITY = 0.82

/**
 * The photo as a JPEG at most MAX_SIDE on its longer side, so a 12 MB phone
 * photo becomes ~300 KB, and HEIC (iPhone) becomes something every browser
 * and the model can read. When the browser cannot decode it, the file as it is
 * (the server then refuses what it does not take).
 */
export async function shrinkPhoto(file: File): Promise<Blob> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    return file
  }
  const { width, height } = fitWithin(bitmap.width, bitmap.height, MAX_SIDE)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    bitmap.close()
    return file
  }
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY))
  return blob ?? file
}
