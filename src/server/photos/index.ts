// The guest's photos: stored when they attach them in the chat, read again
// when the agent looks at them. Supabase Storage (the private guest-photos
// bucket) behind a seam, with an in-memory adapter for tests.
import { checkPhoto, PHOTO_BUCKET, photoPathFor, typeOfPhoto, type PhotoType } from '../../domain/photos/index.ts'
import type { Db } from '../supabase/index.ts'

export type Photo = { type: PhotoType; bytes: Uint8Array }

export type Photos = {
  name: string
  /**
   * Stores one photo of `reservationId` and answers its path, for the guest's
   * next message. The bytes decide the type, never what the request claims:
   * anything but a JPEG, PNG or WebP under MAX_PHOTO_BYTES is refused.
   * Throws only when storage fails.
   */
  save(reservationId: string, bytes: Uint8Array): Promise<{ ok: true; path: string } | { ok: false; reason: 'empty' | 'too_large' | 'not_an_image' }>
  /** A stored photo, or null when there is none at `path` (or storage fails: the agent goes on without it). */
  load(path: string): Promise<Photo | null>
}

/** The real adapter: the private bucket, written with the service role. */
export function storagePhotos(db: Db, newId: () => string = () => crypto.randomUUID()): Photos {
  const bucket = () => db.storage.from(PHOTO_BUCKET)
  return {
    name: 'supabase-storage',
    async save(reservationId, bytes) {
      const checked = checkPhoto(bytes)
      if (!checked.ok) return checked
      const path = photoPathFor(reservationId, newId(), checked.type)
      const { error } = await bucket().upload(path, bytes, { contentType: checked.type, upsert: false })
      if (error) throw new Error(`storing a photo failed: ${error.message}`)
      return { ok: true, path }
    },
    async load(path) {
      const { data, error } = await bucket().download(path)
      if (error || !data) {
        console.error(`photo ${path}: ${error?.message ?? 'not found'}`)
        return null
      }
      return { type: typeOfPhoto(path), bytes: new Uint8Array(await data.arrayBuffer()) }
    },
  }
}

/** The adapter for tests: photos kept in memory. */
export function memoryPhotos(newId: () => string = () => crypto.randomUUID()): Photos {
  const stored = new Map<string, Photo>()
  return {
    name: 'memory',
    async save(reservationId, bytes) {
      const checked = checkPhoto(bytes)
      if (!checked.ok) return checked
      const path = photoPathFor(reservationId, newId(), checked.type)
      stored.set(path, { type: checked.type, bytes })
      return { ok: true, path }
    },
    async load(path) {
      return stored.get(path) ?? null
    },
  }
}
