import type { ComponentProps } from 'react'
import { cx } from './internal/cx'
import './switch.css'

export type SwitchProps = Omit<ComponentProps<'button'>, 'onChange' | 'role' | 'aria-checked' | 'children'> & {
  /** Names the switch for screen readers, e.g. "Guest agent". */
  label: string
  on: boolean
  onChange: (on: boolean) => void
}

/** An on/off switch (as on Agent-Control): a button with role switch, toggled by click, Space or Enter. */
export function Switch({ label, on, onChange, className, disabled, ...rest }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      className={cx('ui-switch', on && 'on', className)}
      onClick={() => onChange(!on)}
      {...rest}
    >
      <span className="ui-switch-knob" aria-hidden="true" />
    </button>
  )
}
