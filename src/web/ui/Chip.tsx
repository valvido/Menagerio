import type { ComponentProps, ReactNode } from 'react'
import { cx } from './internal/cx'

export type ChipProps = Omit<ComponentProps<'button'>, 'children'> & {
  children: ReactNode
  /** Filter is on. Announced as a pressed toggle. */
  selected?: boolean
  /** Number shown after the label, e.g. how many cases match. */
  count?: number
  /** `pill` is the round outlined chip used in lists; `square` the filled one. */
  shape?: 'square' | 'pill'
  size?: 'md' | 'sm'
}

/** A filter chip: a toggle button. */
export function Chip({ children, selected = false, count, shape = 'square', size = 'md', className, type = 'button', ...rest }: ChipProps) {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={cx('chip', shape === 'pill' && 'chip-pill', size === 'sm' && 'chip-sm', selected && 'on', className)}
      {...rest}
    >
      {children}
      {/* The space keeps "Mine 4" apart for screen readers; flex layout drops it visually. */}
      {count !== undefined && ' '}
      {count !== undefined && <span className="n">{count}</span>}
    </button>
  )
}
