// Photos a guest attaches to a chat message, e.g. of a dirty flat or a broken
// boiler. Pure rules shared by web and server: which images we take, how big,
// how many, and where each one is stored. No I/O.
import { z } from 'zod'

/** The image types we store. The guest app turns anything else (HEIC from an iPhone) into JPEG first. */
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export type PhotoType = (typeof PHOTO_TYPES)[number]

/** Largest photo the server takes. Under Vercel's 4.5 MB request limit; the guest app sends ~0.3 MB. */
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024

/** Photos on one message. */
export const MAX_PHOTOS_PER_MESSAGE = 4

/** The private storage bucket the photos live in. */
export const PHOTO_BUCKET = 'guest-photos'

const EXTENSION: Record<PhotoType, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

/**
 * Where a photo is stored: `<reservation id>/<uuid>.<ext>`. The first folder is
 * the reservation, so storage's row-level security lets a guest read only their own.
 */
export const photoPath = z
  .string()
  .regex(/^rsv-[0-9a-f]+\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/, 'a photo path, like rsv-3eeb36b503f1/<uuid>.jpg')

/** The path for a new photo of `reservationId`. */
export function photoPathFor(reservationId: string, id: string, type: PhotoType): string {
  return `${reservationId}/${id}.${EXTENSION[type]}`
}

/** The reservation a photo path belongs to. */
export function reservationOfPhoto(path: string): string {
  return path.slice(0, path.indexOf('/'))
}

/** The image type of a stored photo, from its extension. */
export function typeOfPhoto(path: string): PhotoType {
  const ext = path.slice(path.lastIndexOf('.') + 1)
  return (Object.keys(EXTENSION) as PhotoType[]).find((t) => EXTENSION[t] === ext) ?? 'image/jpeg'
}

const startsWith = (bytes: Uint8Array, at: number, sig: readonly number[]) => sig.every((b, i) => bytes[at + i] === b)

/**
 * What the bytes really are, from their first bytes, whatever the request
 * claims. Null: not an image we take.
 */
export function sniffPhoto(bytes: Uint8Array): PhotoType | null {
  if (startsWith(bytes, 0, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (startsWith(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  // RIFF....WEBP
  if (startsWith(bytes, 0, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, 8, [0x57, 0x45, 0x42, 0x50])) return 'image/webp'
  return null
}

/** Why a photo is not taken, or ok. */
export function checkPhoto(bytes: Uint8Array): { ok: true; type: PhotoType } | { ok: false; reason: 'empty' | 'too_large' | 'not_an_image' } {
  if (bytes.length === 0) return { ok: false, reason: 'empty' }
  if (bytes.length > MAX_PHOTO_BYTES) return { ok: false, reason: 'too_large' }
  const type = sniffPhoto(bytes)
  return type ? { ok: true, type } : { ok: false, reason: 'not_an_image' }
}

/**
 * The size to draw a photo at so its longer side is at most `max`, keeping
 * its shape. Never scales up.
 */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const longer = Math.max(width, height)
  if (longer <= max) return { width, height }
  const scale = max / longer
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}
