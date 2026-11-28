import type { ComponentProps, ElementType } from 'react'
import { cx } from './internal/cx'

type TextTag = 'span' | 'p' | 'div' | 'h1' | 'h2' | 'h3' | 'h4' | 'label' | 'time'

type TypeProps = ComponentProps<'span'> & { as?: TextTag }

export type DisplaySize = 64 | 48 | 40 | 32 | 24 | 20

/** Display type (Inter Tight). Use for headings; pick the level with `as`. */
export function Display({ size, as = 'h2', className, ...rest }: TypeProps & { size: DisplaySize }) {
  const Tag = as as ElementType
  return <Tag className={cx('disp', `d-${size}`, className)} {...rest} />
}

/** Mono uppercase, for labels, ids and button-like captions. */
export function Mono({ size = 'md', as = 'span', className, ...rest }: TypeProps & { size?: 'md' | 'sm' }) {
  const Tag = as as ElementType
  return <Tag className={cx(size === 'sm' ? 'mono-sm' : 'mono', className)} {...rest} />
}

export type TextTone = 'default' | 'sec' | 'muted'

/** Body text. `sec` for supporting text, `muted` for the quietest. */
export function Text({ size = 'md', tone = 'default', as = 'span', className, ...rest }: TypeProps & { size?: 'md' | 'sm' | 'xs'; tone?: TextTone }) {
  const Tag = as as ElementType
  return <Tag className={cx(size === 'sm' && 't-sm', size === 'xs' && 't-xs', tone !== 'default' && tone, className)} {...rest} />
}
