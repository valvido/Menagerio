import type { ComponentProps, ReactNode } from 'react'
import { cx } from './internal/cx'

export type CanvasNodeProps = Omit<ComponentProps<'button'>, 'type'> & {
  /** The node's tag, e.g. "Trigger", "Act", "Agent". */
  kind: string
  /** trigger: black tag · agent: lime tag. */
  kindTone?: 'trigger' | 'agent'
  selected?: boolean
  /** Placed on a canvas (absolute), in px. */
  at: { left: number; top: number; height: number }
}

/** One node of a workflow canvas (design/screens/Flow-Build): a button that opens its settings. */
export function CanvasNode({ kind, kindTone, selected = false, at, className, children, style, ...rest }: CanvasNodeProps) {
  return (
    <button type="button" aria-pressed={selected} className={cx('node', 'ui-node', selected && 'sel', className)} style={{ ...at, ...style }} {...rest}>
      <span className={cx('node-kind', kindTone)}>{kind}</span>
      {children}
    </button>
  )
}

/** The dotted background a canvas sits on. */
export function CanvasGrid({ className, ...rest }: ComponentProps<'div'>) {
  return <div className={cx('dotgrid', className)} {...rest} />
}

/** A labelled group of controls (several fields, checkboxes, a segmented toggle): a fieldset with its legend. */
export function FieldGroup({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <fieldset className={cx('field', 'ui-fieldgroup', className)}>
      <legend>{label}</legend>
      {children}
    </fieldset>
  )
}

