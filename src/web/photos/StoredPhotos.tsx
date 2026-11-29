import type { CSSProperties } from 'react'
import { PhotoStrip } from '../ui'
import { usePhotoUrls } from './usePhotoUrls.ts'

/** Stored photos (paths in the guest-photos bucket) as tiles; each opens full size. */
export function StoredPhotos({ paths, alt = 'Photo', size, style }: { paths: readonly string[]; alt?: string; size?: number; style?: CSSProperties }) {
  const urls = usePhotoUrls(paths)
  if (paths.length === 0) return null
  return <PhotoStrip size={size} style={style} photos={paths.map((p, i) => ({ key: p, url: urls[p] ?? null, alt: paths.length > 1 ? `${alt} ${i + 1} of ${paths.length}` : alt }))} />
}
