import type { ComponentProps } from 'react'
import { cx } from './internal/cx'

export type BubbleProps = ComponentProps<'div'> & {
  /** guest: left, grey. agent: right, black. human (a colleague): right, outlined. */
  from: 'guest' | 'agent' | 'human'
}

/** A chat message. Sits on the guest's side or ours inside a column. */
export function Bubble({ from, className, style, ...rest }: BubbleProps) {
  return (
    <div
      className={cx('bubble', `b-${from}`, className)}
      style={{ alignSelf: from === 'guest' ? 'flex-start' : 'flex-end', ...style }}
      {...rest}
    />
  )
}

/** A system line between messages, e.g. "Case C-2041 opened". */
export function SysLine({ className, ...rest }: ComponentProps<'div'>) {
  return <div className={cx('sysline', className)} {...rest} />
}
