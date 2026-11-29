import type { ComponentProps, ReactNode } from 'react'
import { Link, type LinkProps } from 'react-router'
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

/**
 * A filter chip that is a link, for a filter the URL holds (e.g. one team's work).
 * Marked current, and shown selected, when `current`.
 */
export function ChipLink({ children, current = false, count, className, ...rest }: Omit<LinkProps, 'children'> & { children: ReactNode; current?: boolean; count?: number }) {
  return (
    <Link aria-current={current ? 'page' : undefined} className={cx('chip', 'chip-pill', 'chip-sm', current && 'on', className)} {...rest}>
      {children}
      {count !== undefined && ' '}
      {count !== undefined && <span className="n">{count}</span>}
    </Link>
  )
}
