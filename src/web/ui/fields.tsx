import { useId, type ComponentProps, type ReactNode } from 'react'
import { cx } from './internal/cx'

interface FieldLook {
  /** Always given: it names the control for screen readers. */
  label: string
  /** Hide the label visually (search boxes, the chat input); it is still announced. */
  hideLabel?: boolean
  /** Help below the control, announced as its description. */
  hint?: ReactNode
  /** What is wrong with the value; marks the control invalid. */
  error?: string
}

interface FieldFrameProps extends FieldLook {
  className?: string
  style?: ComponentProps<'div'>['style']
  children: (control: { id: string; describedBy: string | undefined; invalid: boolean }) => ReactNode
}

function FieldFrame({ label, hideLabel, hint, error, className, style, children }: FieldFrameProps) {
  const id = useId()
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = cx(errorId, hintId) || undefined
  return (
    <div className={cx('field', className)} style={style}>
      <label htmlFor={id} className={hideLabel ? 'ui-vh' : undefined}>
        {label}
      </label>
      {children({ id, describedBy, invalid: Boolean(error) })}
      {error && (
        <span id={errorId} className="hint ui-error">
          {error}
        </span>
      )}
      {hint && (
        <span id={hintId} className="hint">
          {hint}
        </span>
      )}
    </div>
  )
}

/** `className` and `style` go to the field around the control; everything else to the control. */
type Frame = Pick<FieldFrameProps, 'className' | 'style'>

export type InputProps = FieldLook &
  Frame &
  Omit<ComponentProps<'input'>, 'size' | 'className' | 'style' | 'id'> & {
    size?: 'md' | 'sm'
    /** Mono letters, for booking codes and door codes. */
    code?: boolean
  }

export function Input({ label, hideLabel, hint, error, className, style, size = 'md', code, ...rest }: InputProps) {
  return (
    <FieldFrame {...{ label, hideLabel, hint, error, className, style }}>
      {({ id, describedBy, invalid }) => (
        <input
          id={id}
          className={cx('input', size === 'sm' && 'input-sm', code && 'code')}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          {...rest}
        />
      )}
    </FieldFrame>
  )
}

export type TextAreaProps = FieldLook & Frame & Omit<ComponentProps<'textarea'>, 'className' | 'style' | 'id'>

export function TextArea({ label, hideLabel, hint, error, className, style, rows = 3, ...rest }: TextAreaProps) {
  return (
    <FieldFrame {...{ label, hideLabel, hint, error, className, style }}>
      {({ id, describedBy, invalid }) => (
        <textarea
          id={id}
          className="input"
          rows={rows}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          {...rest}
        />
      )}
    </FieldFrame>
  )
}

export interface SelectOption {
  value: string
  label: string
}

export type SelectProps = FieldLook &
  Frame &
  Omit<ComponentProps<'select'>, 'size' | 'className' | 'style' | 'id' | 'children'> & {
    options: readonly SelectOption[]
    size?: 'md' | 'sm'
  }

export function Select({ label, hideLabel, hint, error, className, style, options, size = 'md', ...rest }: SelectProps) {
  return (
    <FieldFrame {...{ label, hideLabel, hint, error, className, style }}>
      {({ id, describedBy, invalid }) => (
        <select
          id={id}
          className={cx('input', 'ui-select', size === 'sm' && 'input-sm')}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          {...rest}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </FieldFrame>
  )
}

export type CheckboxProps = Omit<ComponentProps<'input'>, 'type' | 'children'> & {
  /** What ticking it means, e.g. "I agree in writing". */
  label: ReactNode
}

/** A checkbox with its label beside it; the whole label is the target. */
export function Checkbox({ label, className, style, ...rest }: CheckboxProps) {
  return (
    <label className={cx('t-sm ui-check', className)} style={style}>
      <input type="checkbox" {...rest} />
      {label}
    </label>
  )
}

export type ChoiceCardProps = Omit<ComponentProps<'input'>, 'type' | 'children'> & {
  label: ReactNode
  /** A line under the label, e.g. the cost and whether it is within budget. */
  note?: ReactNode
}

/** One option of a radio group (same `name`) as a whole card; the chosen one glows (attn). */
export function ChoiceCard({ label, note, checked, className, style, ...rest }: ChoiceCardProps) {
  return (
    <label className={cx(checked ? 'attn' : 'card', 'ui-choice', className)} style={style}>
      <input type="radio" checked={checked} {...rest} />
      <span className="ui-choice-text">
        <span style={{ fontWeight: 500 }}>{label}</span>
        {note && <span className="t-sm sec">{note}</span>}
      </span>
    </label>
  )
}
