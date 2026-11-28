import { cx } from './internal/cx'

export type OrbState = 'idle' | 'listen' | 'think' | 'speak'

export interface OrbProps {
  state?: OrbState
  /** Diameter in px. Default 48. */
  size?: number
  /** Announce the orb, e.g. "Agent is thinking". Without it the orb is decoration. */
  label?: string
  className?: string
}

/** The agent. */
export function Orb({ state = 'idle', size = 48, label, className }: OrbProps) {
  return (
    <span
      className={cx('orb', state, size < 40 && 'sm', className)}
      style={{ width: size, height: size }}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <span className="petals">
        <span className="petal" />
        <span className="petal p2" />
        <span className="petal p3" />
      </span>
      <span className="rim" />
    </span>
  )
}
