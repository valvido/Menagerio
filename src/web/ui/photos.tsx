import { useRef, type CSSProperties } from 'react'
import { Button, type ButtonProps } from './Button'
import { Icon } from './Icon'

/**
 * A button that opens the phone's camera roll (or camera) and hands the chosen
 * images to `onPick`. The file input stays hidden; the button is what people
 * and screen readers reach.
 */
export function PhotoPicker({ onPick, label = 'Attach photos', multiple = true, ...button }: Omit<ButtonProps, 'onClick' | 'icon' | 'label' | 'children'> & {
  onPick: (files: File[]) => void
  label?: string
  multiple?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <Button {...button} icon={<Icon name="photo" />} label={label} onClick={() => input.current?.click()} />
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple={multiple}
        hidden
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = '' // the same photo can be picked again
          if (files.length) onPick(files)
        }}
      />
    </>
  )
}

export type PhotoTile = {
  key: string
  /** Null while the address is not known yet: a blank tile. */
  url: string | null
  alt: string
  /** uploading: dimmed with a spinner. failed: marked, with remove. */
  state?: 'uploading' | 'failed'
}

/**
 * Photos in a row of square tiles. Each opens full size in a new tab. With
 * `onRemove`, each tile has a remove button (photos not sent yet).
 */
export function PhotoStrip({ photos, size = 72, onRemove, style }: { photos: readonly PhotoTile[]; size?: number; onRemove?: (key: string) => void; style?: CSSProperties }) {
  if (photos.length === 0) return null
  return (
    <ul className="ui-photos" style={style}>
      {photos.map((p) => (
        <li key={p.key} className="ui-photo" data-state={p.state} style={{ width: size, height: size }}>
          {p.url ? (
            <a href={p.url} target="_blank" rel="noreferrer" aria-label={`${p.alt}, open full size`}>
              <img src={p.url} alt={p.alt} loading="lazy" />
            </a>
          ) : (
            <span role="img" aria-label={p.alt} />
          )}
          {p.state === 'uploading' && <span className="ui-photo-spin" aria-hidden="true" />}
          {onRemove && (
            <Button size="sm" variant="secondary" className="ui-photo-remove" icon={<Icon name="close" size={12} />} label={`Remove ${p.alt}`} onClick={() => onRemove(p.key)} />
          )}
        </li>
      ))}
    </ul>
  )
}
