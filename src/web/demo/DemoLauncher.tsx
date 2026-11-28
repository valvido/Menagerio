import { useEffect, useRef, useState } from 'react'
import { Button, Mono, Text } from '../ui'
import { DemoPlayer } from './DemoPlayer'
import { DEMO_SCENARIOS } from './scenarios'
import type { DemoScenario } from './script'
import './demo.css'

/**
 * "Demo", next to the light and dark switch: a small box with the scenarios.
 * Choosing one plays it out on screen (DemoPlayer). Made up in the browser,
 * so it works anywhere the app runs, the deployed site included.
 */
export function DemoLauncher({ opens = 'down' }: { opens?: 'down' | 'up' }) {
  const [open, setOpen] = useState(false)
  const [playing, setPlaying] = useState<DemoScenario | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLElement>(null)

  // The box closes on Escape or a click outside it.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    const onClick = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onClick)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onClick)
    }
  }, [open])

  function play(scenario: DemoScenario) {
    setOpen(false)
    setPlaying(scenario)
  }

  return (
    <div className="demo-launcher">
      <Button ref={button} size="sm" variant="secondary" aria-expanded={open} aria-controls="demo-box" onClick={() => setOpen(!open)}>
        ▶ Demo
      </Button>
      {open && (
        <section id="demo-box" ref={box} aria-label="Demo scenarios" className={`demo-box demo-box-${opens}`}>
          <Text size="xs" tone="muted">
            Watch a scenario play out, step by step
          </Text>
          <ul className="demo-box-list">
            {DEMO_SCENARIOS.map((s) => (
              <li key={s.id}>
                <Button variant="ghost" block className="demo-box-item" onClick={() => play(s)}>
                  <span className="demo-box-title">
                    <Mono size="sm">{s.id}</Mono> {s.title}
                  </span>
                  <Text size="xs" tone="sec">
                    {s.summary}
                  </Text>
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {playing && (
        <DemoPlayer
          scenario={playing}
          onClose={() => {
            setPlaying(null)
            button.current?.focus()
          }}
        />
      )}
    </div>
  )
}
