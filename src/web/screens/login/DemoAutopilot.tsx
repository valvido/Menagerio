import { useEffect, useState } from 'react'
import { DEMO_PEOPLE, type AutopilotStatus, type DemoPerson, type DemoScenario, type DemoScenarioInfo } from '../../../domain/autopilot'
import { Button, Chip, Display, Glass, Mono, Text } from '../../ui'
import { autopilot } from './autopilotApi'

const PHASE: Record<AutopilotStatus['phase'], string> = {
  idle: 'Pick a scenario and whose screen to watch.',
  preparing: 'Getting ready…',
  playing: 'Playing…',
  done: 'Played to the end. The windows stay open to look around.',
  failed: 'The run stopped on a step.',
  stopped: 'Stopped.',
}

const active = (s: AutopilotStatus | null) => s?.phase === 'preparing' || s?.phase === 'playing'

/**
 * "Play a demo" on the login page, only when the local server runs the world
 * player (WORLD=on): plays a demo scenario end to end in browser windows of
 * its own, signing in as each person and doing their part. Pick a person to
 * watch only their screen, or everyone to see all windows side by side.
 */
export function DemoAutopilot() {
  const [scenarios, setScenarios] = useState<DemoScenarioInfo[] | null>(null)
  const [status, setStatus] = useState<AutopilotStatus | null>(null)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void autopilot.state().then((s) => {
      if (!s) return
      setScenarios(s.scenarios)
      setStatus(s.status)
    })
  }, [])

  // Follow the run while the panel is open.
  useEffect(() => {
    if (!open) return
    const timer = setInterval(() => {
      void autopilot.state().then((s) => s && setStatus(s.status))
    }, 1000)
    return () => clearInterval(timer)
  }, [open])

  if (!scenarios) return null

  async function play(scenario: DemoScenario, watch: DemoPerson[] | 'everyone') {
    setError(null)
    const answer = await autopilot.start(scenario, watch)
    if (answer.ok) setStatus(answer.status)
    else {
      if (answer.status) setStatus(answer.status)
      setError(answer.error === 'busy' ? 'A demo is already playing. Stop it first.' : 'The server did not answer. Is npm run dev still running?')
    }
  }

  async function stop() {
    const s = await autopilot.stop()
    if (s) setStatus(s)
  }

  const running = active(status)
  return (
    <div style={{ position: 'relative' }}>
      <Button size="sm" variant={running ? 'brand' : 'secondary'} aria-expanded={open} aria-controls="demo-autopilot" onClick={() => setOpen(!open)}>
        {running ? 'Demo playing…' : 'Play a demo'}
      </Button>
      {open && (
        <Glass
          as="section"
          id="demo-autopilot"
          aria-label="Play a demo"
          style={{ position: 'absolute', right: 0, top: 'calc(100% + 8px)', zIndex: 20, width: 'min(420px, calc(100vw - 40px))', padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <Display size={20} as="h2">
              Play a demo
            </Display>
            <Text size="sm" tone="sec">
              A browser signs in as each person and plays the scenario by itself. Pick whose screen to watch; the others play their part out of sight.
            </Text>
          </div>

          {scenarios.map((s) => (
            <div key={s.id} role="group" aria-label={`${s.id}: ${s.title}`} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
                <Mono size="sm">{s.id}</Mono>
                <Text style={{ fontWeight: 600 }}>{s.title}</Text>
                <Text size="xs" tone="muted">
                  ~{s.minutes} min
                </Text>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                <Chip shape="pill" size="sm" selected={status?.scenario === s.id && status.watch.length === s.people.length && running} disabled={running} onClick={() => void play(s.id, 'everyone')}>
                  Everyone
                </Chip>
                {s.people.map((p) => (
                  <Chip
                    key={p}
                    shape="pill"
                    size="sm"
                    title={DEMO_PEOPLE[p].role}
                    aria-label={`Watch ${DEMO_PEOPLE[p].name} (${DEMO_PEOPLE[p].role})`}
                    selected={running && status?.scenario === s.id && status.watch.length === 1 && status.watch[0] === p}
                    disabled={running}
                    onClick={() => void play(s.id, [p])}
                  >
                    {DEMO_PEOPLE[p].name}
                  </Chip>
                ))}
              </div>
            </div>
          ))}

          <div role="status" aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <Text size="sm" style={{ fontWeight: 600 }}>
              {status?.scenario ? `${status.scenario} · ` : ''}
              {PHASE[status?.phase ?? 'idle']}
            </Text>
            {status?.error && (
              <Text size="sm" style={{ color: 'var(--color-danger, #c0392b)' }}>
                {status.error}
              </Text>
            )}
            {status && status.steps.length > 0 && (
              <ol aria-label="Steps played" style={{ margin: 0, paddingLeft: 18, maxHeight: 160, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}>
                {status.steps.slice(-6).map((step, i) => (
                  <li key={status.steps.length - 6 + i}>
                    <Text size="xs" tone="sec">
                      {step.who ? `${DEMO_PEOPLE[step.who].name}: ` : ''}
                      {step.text}
                    </Text>
                  </li>
                ))}
              </ol>
            )}
          </div>

          {error && (
            <Text role="alert" size="sm" style={{ color: 'var(--color-danger, #c0392b)' }}>
              {error}
            </Text>
          )}

          {(running || status?.phase === 'done' || status?.phase === 'failed') && (
            <Button variant="ghost" size="sm" onClick={() => void stop()}>
              {running ? 'Stop the demo' : 'Close the demo windows'}
            </Button>
          )}
        </Glass>
      )}
    </div>
  )
}
