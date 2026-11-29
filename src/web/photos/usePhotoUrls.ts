// Stored photos are private: the browser reads each through a short-lived signed URL.
import { useEffect, useState } from 'react'
import { PHOTO_BUCKET } from '../../domain/photos'
import { supabase } from '../session'

/** Signed URLs last an hour; one is used again until ten minutes before it ends. */
const SIGNED_FOR_S = 60 * 60
const REUSE_MS = 50 * 60 * 1000
const signed = new Map<string, { url: string; until: number }>()

/** Signed URLs for stored photos, by path. A path is missing until its URL is known (or when it cannot be read). */
export function usePhotoUrls(paths: readonly string[]): Record<string, string> {
  const key = paths.join('|')
  // Bumped when new URLs arrive: the cache is read at render time.
  const [, setArrived] = useState(0)
  useEffect(() => {
    const missing = (key ? key.split('|') : []).filter((p) => !fresh(p))
    if (missing.length === 0) return
    let live = true
    void supabase.storage
      .from(PHOTO_BUCKET)
      .createSignedUrls(missing, SIGNED_FOR_S)
      .then(({ data }) => {
        for (const row of data ?? []) if (row.path && row.signedUrl) signed.set(row.path, { url: row.signedUrl, until: Date.now() + REUSE_MS })
        if (live) setArrived((n) => n + 1)
      })
    return () => {
      live = false
    }
  }, [key])
  return known(paths)
}

const fresh = (path: string) => (signed.get(path)?.until ?? 0) > Date.now()
const known = (paths: readonly string[]) => Object.fromEntries(paths.filter(fresh).map((p) => [p, signed.get(p)!.url]))
