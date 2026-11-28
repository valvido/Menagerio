import { useCallback, useEffect, useState } from 'react'
import { Button, Card, Chip, Display, Mono, Panel, Select, Tag, Text } from '../../ui'
import { demoView, stopToPlay, type Situation, type WorldState } from './logic/demo'
import { clockTime, dayAndTime } from './logic/time'
import { world, type WorldAnswer } from './worldApi'

const SITUATIONS: { value: Situation | 'all'; label: string }[] = [
  { value: 'all', label: 'Both' },
  { value: 'S01', label: 'S01 Heating' },
  { value: 'S02', label: 'S02 Late arrival' },
]

const ERRORS: Record<Exclude<WorldAnswer, { ok: true }>['error'], string> = {
  off: 'The world player is off on this server (start it with WORLD=on).',
  forbidden: 'Only Guest Communication and Guest Experience can play the world.',
  signed_out: 'Your session ended. Sign in again.',
  unavailable: 'The server did not answer. Try again.',
}

const day = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', weekday: 'short' }).format(new Date(iso))

/**
 * The demo control (/admin/demo, design gap "Replaying the day"): plays the
 * timed events of Arbio's situations S01 and S02 into the real server, one
 * at a time or up to a time, and shows what happened and what comes next.
 */
export function DemoScreen() {
  const [state, setState] = useState<WorldState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [situation, setSituation] = useState<Situation | 'all'>('all')
  const [until, setUntil] = useState('')

  const take = useCallback((answer: WorldAnswer) => {
    if (answer.ok) {
      setState(answer.state)
      setError(null)
    } else setError(ERRORS[answer.error])
  }, [])
  const run = async (action: () => Promise<WorldAnswer>) => {
    setBusy(true)
    const answer = await action()
    take(answer)
    // A play that failed half way may have played some rows: show where the world stands now, keeping the error.
    if (!answer.ok) {
      const now = await world.state()
      if (now.ok) setState(now.state)
    }
    setBusy(false)
  }

  useEffect(() => {
    void world.state().then(take)
  }, [take])

  const view = state ? demoView(state, situation) : null
  const stop = view ? stopToPlay(view.stops, until) : ''

  return (
    <>
      <header className="adm-head">
        <div className="adm-stack-8">
          <Mono size="sm" className="muted">
            World player · the situations’ timed events, played into the real server
          </Mono>
          <Display size={48} as="h1">
            Demo
          </Display>
        </div>
        {view && (
          <Text role="status" aria-label="Server time">
            Server time <strong>{dayAndTime(new Date(view.now))}</strong>
          </Text>
        )}
      </header>

      {error && (
        <Text role="alert" style={{ fontWeight: 600 }}>
          {error}
        </Text>
      )}

      {view && (
        <div className="adm-stack-12">
          <div className="adm-row-8 adm-wrap" role="group" aria-label="Situation">
            {SITUATIONS.map((s) => (
              <Chip key={s.value} shape="pill" selected={situation === s.value} onClick={() => setSituation(s.value)}>
                {s.label}
              </Chip>
            ))}
          </div>

          <div className="adm-cards">
            <Card as="section" aria-label="Last played" className="adm-stack-8" style={{ padding: 16 }}>
              <Mono size="sm" className="muted">
                Happened
              </Mono>
              {view.last ? <Event at={view.last.at} what={view.last.what} situation={view.last.situation} note={view.last.result === 'skipped' ? `Skipped: ${view.last.why}` : undefined} /> : <Text tone="sec">Nothing played yet.</Text>}
            </Card>
            <Card as="section" aria-label="Next event" className="adm-stack-8" style={{ padding: 16 }}>
              <Mono size="sm" className="muted">
                Next
              </Mono>
              {view.next ? <Event at={view.next.at} what={view.next.what} situation={view.next.situation} /> : <Text tone="sec">Nothing left to play.</Text>}
              <Button variant="primary" disabled={busy || !view.next} onClick={() => void run(() => world.next(situation))}>
                Play next event
              </Button>
            </Card>
            <Card as="section" aria-label="Jump ahead" className="adm-stack-8" style={{ padding: 16 }}>
              <Select
                label="Play until"
                value={stop}
                disabled={busy || view.stops.length === 0}
                onChange={(e) => setUntil(e.target.value)}
                options={view.stops.map((s) => ({ value: s.at, label: `${day(s.at)} ${clockTime(s.at)} · ${s.what}` }))}
              />
              <Button disabled={busy || !stop} onClick={() => void run(() => world.playUntil(stop, situation))}>
                Play until {stop ? `${day(stop)} ${clockTime(stop)}` : ''}
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => void run(world.reset)}>
                Reset to Saturday 10:00
              </Button>
              <Text size="xs" tone="muted">
                Reset gives a clean day: cases, jobs, messages, the Playbook and the locks as seeded, the clock back at Saturday 10:00. Open screens show it once reloaded.
              </Text>
            </Card>
          </div>

          <div className="adm-cards">
            <Panel as="section" aria-labelledby="demo-upcoming" className="adm-stack-8" style={{ padding: 16 }}>
              <Display size={20} as="h2" id="demo-upcoming">
                Coming up
              </Display>
              <ol aria-label="Coming up" className="adm-stack-12" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {view.upcoming.map((r) => (
                  <li key={r.id}>
                    <Event at={r.at} what={r.what} situation={r.situation} />
                  </li>
                ))}
              </ol>
            </Panel>
            <Panel as="section" aria-labelledby="demo-played" className="adm-stack-8" style={{ padding: 16 }}>
              <Display size={20} as="h2" id="demo-played">
                Played
              </Display>
              <ol aria-label="Played" className="adm-stack-12" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {view.played.map((p) => (
                  <li key={p.id}>
                    <Event at={p.at} what={p.what} situation={p.situation} note={p.result === 'skipped' ? `Skipped: ${p.why}` : undefined} />
                  </li>
                ))}
              </ol>
            </Panel>
          </div>
        </div>
      )}
    </>
  )
}

function Event(props: { at: string; what: string; situation: Situation; note?: string }) {
  return (
    <div className="adm-stack-4">
      <div className="adm-row-8">
        <Tag>{props.situation}</Tag>
        <Mono size="sm">
          {day(props.at)} {clockTime(props.at)}
        </Mono>
      </div>
      <Text>{props.what}</Text>
      {props.note && (
        <Text size="xs" tone="muted">
          {props.note}
        </Text>
      )}
    </div>
  )
}
