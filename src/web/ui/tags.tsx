import type { ComponentProps } from 'react'
import { cx } from './internal/cx'
import { scopeLabel, type JobScope } from './status'

type SpanProps = ComponentProps<'span'>

/** A team label, e.g. Cleaning partner, Property Management. */
export function Tag({ className, ...rest }: SpanProps) {
  return <span className={cx('tag', className)} {...rest} />
}

/** A tag that does something when clicked, e.g. a ticket chip that opens the ticket. */
export function TagButton({ className, type = 'button', ...rest }: ComponentProps<'button'>) {
  return <button type={type} className={cx('tag', 'ui-tag-button', className)} {...rest} />
}

/** The lime label, e.g. "On call · Sat 28.11.". Small things only. */
export function TagBrand({ className, ...rest }: SpanProps) {
  return <span className={cx('tag-brand', className)} {...rest} />
}

/** What a job covers: reservation, unit or multi-unit. */
export function Scope({ scope, className, ...rest }: Omit<SpanProps, 'children'> & { scope: JobScope }) {
  return (
    <span className={cx('scope', className)} {...rest}>
      {scopeLabel(scope)}
    </span>
  )
}
