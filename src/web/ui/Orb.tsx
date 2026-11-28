import { useContext, useEffect, useRef, useState, type PointerEvent } from 'react'
import { cx } from './internal/cx'
import { registerHeliosOrb, type HeliosConfig } from './internal/helios'
import { ThemeContext } from './themeContext'

export type OrbState = 'idle' | 'listen' | 'think' | 'speak'

export interface OrbProps {
  state?: OrbState
  /** Diameter in px. Default 48. */
  size?: number
  /** Announce the orb, e.g. "Agent is thinking". Without it the orb is decoration. */
  label?: string
  /** Optional 0..1 live audio level getter (mic RMS or TTS output). */
  level?: () => number
  /** Override surface polarity when the orb sits inside a permanently dark pill in Day mode. */
  theme?: 'light' | 'dark'
  className?: string
}

/** The agent: Arbio Helios WebGL2 orb, with automatic CSS fallback when WebGL2 is unavailable. */
export function Orb({ state = 'idle', size = 48, label, level, theme: themeOverride, className }: OrbProps) {
  const themeCtx = useContext(ThemeContext)
  const dark = (themeOverride ?? themeCtx?.theme ?? 'light') === 'dark'
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [glActive, setGlActive] = useState(false)
  const pointer = useRef({ x: 0, y: 0 })
  const configRef = useRef<HeliosConfig>({ state, dark, level, pointerX: 0, pointerY: 0 })
  const handleRef = useRef<{ refresh(): void; dispose(): void } | null>(null)

  useEffect(() => {
    configRef.current = { state, dark, level, pointerX: pointer.current.x, pointerY: pointer.current.y }
    handleRef.current?.refresh()
  }, [state, dark, level])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const handle = registerHeliosOrb(
      canvas,
      () => ({ ...configRef.current, pointerX: pointer.current.x, pointerY: pointer.current.y }),
      () => setGlActive(true),
    )
    handleRef.current = handle
    return () => {
      handle?.dispose()
      handleRef.current = null
    }
  }, [])

  const interactive = size >= 80
  const onPointerMove = interactive
    ? (e: PointerEvent<HTMLSpanElement>) => {
        const rect = e.currentTarget.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return
        pointer.current.x = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1))
        pointer.current.y = Math.max(-1, Math.min(1, -(((e.clientY - rect.top) / rect.height) * 2 - 1)))
      }
    : undefined
  const onPointerLeave = interactive
    ? () => {
        pointer.current.x = 0
        pointer.current.y = 0
      }
    : undefined

  return (
    <span
      className={cx('orb', state, size < 40 && 'sm', glActive && 'ui-orb-gl', className)}
      style={{ width: size, height: size }}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <canvas ref={canvasRef} className="ui-orb-canvas" aria-hidden="true" />
      <span className="petals">
        <span className="petal" />
        <span className="petal p2" />
        <span className="petal p3" />
      </span>
      <span className="rim" />
    </span>
  )
}

/** The orb as a button, e.g. press to start or stop speaking. `label` names what a press does; `pressed` whether recording is active. */
export function OrbButton({
  label,
  pressed,
  disabled,
  onClick,
  state,
  size,
  level,
  theme,
  className,
}: Omit<OrbProps, 'label'> & { label: string; pressed: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className={cx('ui-orb-button', className)}
      aria-pressed={pressed}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Orb state={state} size={size} level={level} theme={theme} />
    </button>
  )
}
