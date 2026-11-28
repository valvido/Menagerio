import { useEffect, useRef, type ReactNode } from 'react'
import { Avatar, Bubble, Button, CaseStatusPill, Display, JobStatusPill, Mono, SysLine, Text, TypingBubble, UrgencyPill } from '../ui'
import type { DemoScenario, DemoState } from './script'
import { usePlayer } from './usePlayer'
import './demo.css'

/**
 * A scenario played out on screen: the guest's chat, Guest Communication's
 * cases and the team's jobs side by side, a caption for each step, and the
 * controls to pause, go back or step on. Everything is made up in the
 * browser: no one signs in and nothing is saved.
 */
export function DemoPlayer({ scenario, onClose }: { scenario: DemoScenario; onClose: () => void }) {
  const player = usePlayer(scenario)
  const { state } = player
  const close = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    close.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="demo-backdrop">
      <div role="dialog" aria-modal="true" aria-labelledby="demo-title" className="demo-player">
        <header className="demo-bar">
          <div className="demo-heading">
            <Mono size="sm">{scenario.id}</Mono>
            <Display size={20} as="h2" id="demo-title">
              {scenario.title}
            </Display>
          </div>
          <div className="demo-controls">
            <span className="demo-clock" role="status" aria-label="Time in the story">
              Sat {state.at ?? '—'}
            </span>
            <Text size="xs" tone="muted">
              Step {player.played} of {player.total}
            </Text>
            <Button size="sm" variant="secondary" onClick={player.back} disabled={player.played === 0}>
              Back
            </Button>
            <Button size="sm" variant="secondary" onClick={player.toggle}>
              {player.done ? 'Play again' : player.playing ? 'Pause' : 'Play'}
            </Button>
            <Button size="sm" variant="secondary" onClick={player.next} disabled={player.done}>
              Next
            </Button>
            <Button size="sm" variant="primary" ref={close} onClick={onClose}>
              Close
            </Button>
          </div>
        </header>

        <p className="demo-caption" aria-live="polite">
          {state.who ? <strong>{state.who}: </strong> : null}
          {state.caption ?? 'Starting…'}
        </p>

        <div className="demo-screens">
          <Screen title={scenario.screens.guest} active={state.screen === 'guest'}>
            <GuestChat state={state} />
          </Screen>
          <Screen title={scenario.screens.ops} active={state.screen === 'ops'}>
            <Cases state={state} />
          </Screen>
          <Screen title={scenario.screens.team} active={state.screen === 'team'}>
            <Jobs state={state} />
          </Screen>
        </div>
      </div>
    </div>
  )
}

function Screen({ title, active, children }: { title: string; active: boolean; children: ReactNode }) {
  return (
    <section aria-label={title} className={`demo-screen${active ? ' is-active' : ''}`} aria-current={active ? 'step' : undefined}>
      <h3 className="demo-screen-title">{title}</h3>
      <div className="demo-screen-body">{children}</div>
    </section>
  )
}

function GuestChat({ state }: { state: DemoState }) {
  const end = useRef<HTMLDivElement>(null)
  // A block body on purpose: Chrome's smooth scrollIntoView returns a Promise, and an
  // effect that returns it hands React a "clean-up" that crashes the player.
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end', behavior: 'smooth' })
  }, [state.messages.length, state.typing])
  return (
    <div className="demo-chat" role="log" aria-label="Guest chat">
      {state.messages.length === 0 && <SysLine>No messages yet</SysLine>}
      {state.messages.map((m, i) => (
        <Bubble key={i} from={m.from} className="demo-pop">
          {m.from === 'human' && <span className="demo-from">Marek · Arbio</span>}
          {m.text}
        </Bubble>
      ))}
      {state.typing && <TypingBubble />}
      <div ref={end} />
    </div>
  )
}

function Cases({ state }: { state: DemoState }) {
  return (
    <div className="demo-stack">
      {state.cases.length === 0 && <Text size="sm" tone="muted">No cases yet</Text>}
      {state.cases.map((c) => (
        <article key={c.id} className="demo-card demo-pop" aria-label={`${c.id}: ${c.title}`}>
          <div className="demo-card-head">
            <Mono size="sm">{c.id}</Mono>
            <CaseStatusPill status={c.status} />
            <UrgencyPill urgency={c.urgency} />
          </div>
          <Text style={{ fontWeight: 600 }}>{c.title}</Text>
          <div className="demo-owner">
            <Avatar name={c.owner} size="sm" />
            <Text size="sm" tone="sec">
              {c.owner}
            </Text>
          </div>
          {c.note && (
            <Text size="sm" className="demo-note">
              Handover: {c.note}
            </Text>
          )}
        </article>
      ))}
      {state.suggestion && (
        <aside className="demo-card demo-suggest demo-pop" aria-label="Copilot suggests">
          <Text size="xs" tone="muted">
            Copilot suggests
          </Text>
          <Text size="sm">{state.suggestion}</Text>
        </aside>
      )}
      {state.log.length > 0 && (
        <ol className="demo-log" aria-label="Case timeline">
          {state.log.map((l, i) => (
            <li key={i} className="demo-pop">
              <Mono size="sm">{l.at}</Mono> <Text size="sm">{l.text}</Text>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

function Jobs({ state }: { state: DemoState }) {
  return (
    <div className="demo-stack">
      {state.jobs.length === 0 && <Text size="sm" tone="muted">No jobs yet</Text>}
      {state.jobs.map((j) => (
        <article key={j.id} className="demo-card demo-pop" aria-label={`${j.id}: ${j.title}`}>
          <div className="demo-card-head">
            <Mono size="sm">{j.id}</Mono>
            <JobStatusPill status={j.status} waitingFor={j.waitingFor ?? null} />
          </div>
          <Text style={{ fontWeight: 600 }}>{j.title}</Text>
          <Text size="xs" tone="muted">
            {j.team}
          </Text>
          {j.options && (
            <ul className="demo-options" aria-label="Options">
              {j.options.map((o) => (
                <li key={o} className={o === j.chosen ? 'is-chosen' : undefined}>
                  {o === j.chosen ? '✓ ' : ''}
                  {o}
                </li>
              ))}
            </ul>
          )}
          {j.detail && (
            <Text size="sm" tone="sec">
              {j.detail}
            </Text>
          )}
        </article>
      ))}
    </div>
  )
}

