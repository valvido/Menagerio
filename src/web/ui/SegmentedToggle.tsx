import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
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
  const chosen = options.findIndex((o) => o.value === value)
  // With no option chosen yet, the first one is still reachable by Tab.
  const tabStop = Math.max(0, chosen)
  const groupRef = useRef<HTMLDivElement>(null)
  // Where the chosen option sits. Options size to their labels on narrow screens, so measure rather than assume equal widths.
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null)

  useLayoutEffect(() => {
    const measure = () => {
      const el = refs.current[chosen]
      const group = groupRef.current
      if (!el || !group) return setThumb(null)
      const box = el.getBoundingClientRect()
      setThumb({ left: box.left - group.getBoundingClientRect().left, width: box.width })
    }
    measure()
    if (typeof ResizeObserver === 'undefined' || !groupRef.current) return
    const observer = new ResizeObserver(measure)
    observer.observe(groupRef.current)
    return () => observer.disconnect()
  }, [chosen, options.length])

  function choose(index: number) {
    refs.current[index]?.focus()
    onChange(options[index].value)
  }

  function onKeyDown(event: KeyboardEvent) {
    const last = options.length - 1
    let next: number | undefined
    if (Object.hasOwn(STEP, event.key)) next = (tabStop + STEP[event.key] + options.length) % options.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = last
    if (next === undefined) return
    event.preventDefault()
    choose(next)
  }

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={label}
      className={cx('seg', 'ui-seg', size === 'sm' && 'seg-sm', className)}
      onKeyDown={onKeyDown}
    >
      {/* The chosen look, drawn once and slid to the chosen option. */}
      {thumb && (
        <span
          className="ui-seg-thumb"
          aria-hidden="true"
          style={{ width: thumb.width, transform: `translateX(${thumb.left}px)` } as CSSProperties}
        />
      )}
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
            tabIndex={i === tabStop ? 0 : -1}
            onClick={() => choose(i)}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
