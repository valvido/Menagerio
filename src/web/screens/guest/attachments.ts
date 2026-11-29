// The photos a guest attached to the message they are writing. Each uploads
// as soon as it is picked; the message goes once none is still uploading.
// Pure: no React, no I/O.
import { MAX_PHOTOS_PER_MESSAGE } from '../../../domain/photos'

export type Attachment = {
  key: string
  /** A local preview (object URL) of the photo. */
  preview: string
  state: 'uploading' | 'ready' | 'failed'
  /** Where it is stored, once ready. */
  path?: string
}

/** How many of `picked` photos fit on the message, next to those already attached. */
export function roomFor(attached: readonly Attachment[], picked: number): number {
  return Math.max(0, Math.min(picked, MAX_PHOTOS_PER_MESSAGE - attached.length))
}

/**
 * What a message would send now: its text and the stored photos. Null while a
 * photo is still uploading, or when there is nothing to send. A failed photo
 * is left out (the guest sees it marked and can remove it).
 */
export function toSend(draft: string, attached: readonly Attachment[]): { text: string; photos: string[]; previews: string[] } | null {
  if (attached.some((a) => a.state === 'uploading')) return null
  const ready = attached.filter((a): a is Attachment & { path: string } => a.state === 'ready' && !!a.path)
  const text = draft.trim()
  if (!text && ready.length === 0) return null
  return { text, photos: ready.map((a) => a.path), previews: ready.map((a) => a.preview) }
}
