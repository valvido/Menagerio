import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { cx } from './internal/cx'

export interface SegmentOption<T extends string> {
  value: T
  label: ReactNode
}

export interface SegmentedToggleProps<T extends string> {
  /** Names the group for screen readers, e.g. "Who are you". */
  label: string
  options: readonly SegmentOption<T>[]
  value: T
  onChange: (value: T) => void
  size?: 'md' | 'sm'
  className?: string
}

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

/**
 * Pick one of a few options. A radio group: Tab reaches the chosen option,
 * the arrow keys move the choice, Home and End jump to the ends.
 */
export function SegmentedToggle<T extends string>({ label, options, value, onChange, size = 'md', className }: SegmentedToggleProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const chosen = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  )

  function choose(index: number) {
    refs.current[index]?.focus()
    onChange(options[index].value)
  }

  function onKeyDown(event: KeyboardEvent) {
    const last = options.length - 1
    let next: number | undefined
    if (event.key in STEP) next = (chosen + STEP[event.key] + options.length) % options.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = last
    if (next === undefined) return
    event.preventDefault()
    choose(next)
  }

  return (
    <div role="radiogroup" aria-label={label} className={cx('seg', size === 'sm' && 'seg-sm', className)} onKeyDown={onKeyDown}>
      {options.map((o, i) => {
        const on = i === chosen
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            className={on ? 'on' : undefined}
            onClick={() => choose(i)}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
