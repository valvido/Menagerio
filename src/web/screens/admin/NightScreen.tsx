// The night phone (package 16): the night colleague's call screen, made for a
// phone. The call is Live assist's (answer, talk, end); this screen adds what
// the agent worked out for the night: what the locks did, warnings, the steps
// to do now with their buttons, and the other cases open tonight. The brief
// comes from the server (GET /api/night/calls/:id) and is read again whenever
// the case's timeline, messages or jobs change.
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { MARK_LABEL, type NightStep } from '../../../domain/night'
import { useLiveQuery } from '../../live'
import { Attn, Avatar, Button, ButtonLink, Card, Mono, Orb, Panel, Pill, Text } from '../../ui'
import { callsApi } from './callsApi'
import { useAdmin } from './data'
import { callLength, type CallRow } from './logic/calls'
import { nightCallOf } from './logic/night'
import { nightApi, type NightBrief } from './nightApi'
import { useMic } from './useMic'
import './night.css'

const clock = (iso: string | Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

export function NightScreen() {
  const data = useAdmin()
  const { id } = useParams()
  const call = nightCallOf(data.calls, data.me.personId, id)
  return (
    <div className="night">
      <header className="night-head">
        <Pill tone="progress">Night phone · {clock(data.now)}</Pill>
        <Link to="/admin/night/handover" className="night-link">
          Morning handover
        </Link>
      </header>
      {call ? (
        <NightCall key={call.id} call={call} />
      ) : (
        <Text tone="sec" role="status">
          {data.loading ? 'Loading calls…' : 'No call right now. At night, when a guest asks for a person, the call rings here and you get an SMS.'}
        </Text>
      )}
    </div>
  )
}

function NightCall({ call }: { call: CallRow }) {
  const data = useAdmin()
  const navigate = useNavigate()
  const mine = call.status === 'live' && call.colleague_id === data.me.personId
  const brief = useLiveQuery<NightBrief>(
    `night:${call.id}`,
    async () => {
      const answer = await nightApi.brief(call.id)
      if (!answer.ok) throw new Error(answer.error)
      return answer.value
    },
    [
      { table: 'events', filter: { case_id: call.case_id } },
      { table: 'messages', filter: { case_id: call.case_id } },
      { table: 'case_jobs', filter: { case_id: call.case_id } },
      { table: 'calls', filter: { id: call.id } },
    ],
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (action: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true)
    setError(null)
    try {
      const result = await action()
      if (!result.ok) setError(result.error ?? 'That did not work. Try again.')
      else brief.reload()
    } finally {
      setBusy(false)
    }
  }
  const say = (text: string) => run(() => callsApi.say(call.id, { id: crypto.randomUUID(), text }))
  const mic = useMic(mine, (text) => void say(text))
  const b = brief.value
  const name = b?.caller.name ?? data.stays.get(call.reservation_resource_id)?.guestName ?? 'Guest'
  const length = call.answered_at ? callLength(data.now.getTime() - Date.parse(call.answered_at)) : null

  return (
    <>
      <Attn as="section" aria-label={`Call with ${name}`} className="night-call">
        <div className="night-caller">
          <Avatar name={name} size="lg" />
          <span className="night-grow">
            <Text as="p" className="disp d-20">
              {name}
            </Text>
            <Text size="sm" tone="sec">
              {call.status === 'ringing' ? 'Calling' : call.status === 'live' ? 'On the call' : 'Call ended'}
              {b ? ` · ${b.caller.unitName} · ${b.caller.language.toUpperCase()}` : ''}
            </Text>
          </span>
          <Mono size="sm">{length ?? clock(call.rang_at)}</Mono>
        </div>

        {b && b.happened.length > 0 && (
          <Panel as="section" aria-label="What happened" className="night-happened">
            <ol className="night-list">
              {b.happened.map((h) => (
                <li key={`${h.at}${h.text}`} className="night-happened-row">
                  <span className={h.ok ? 'night-dot ok' : 'night-dot bad'} aria-label={h.ok ? 'Worked' : 'Failed'}>
                    {h.ok ? '✓' : '!'}
                  </span>
                  <Text size="sm">{h.text}</Text>
                </li>
              ))}
            </ol>
          </Panel>
        )}
        {b?.warnings.map((w) => (
          <Text key={w.kind} as="p" size="xs" tone="sec" role="note">
            {w.text}
          </Text>
        ))}

        <div className="night-buttons">
          {call.status === 'ringing' && (
            <Button
              variant="brand"
              disabled={busy}
              onClick={() => {
                mic.start() // from the click, so the browser lets the mic open
                void run(() => callsApi.answer(call.id))
              }}
            >
              Answer
            </Button>
          )}
          {mine && (
            <>
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => {
                  mic.stop()
                  void run(async () => {
                    const answer = await callsApi.end(call.id, true)
                    if (answer.ok) navigate(`/admin/night/${call.id}`, { replace: true })
                    return answer
                  })
                }}
              >
                End call
              </Button>
              <Button aria-pressed={mic.state !== 'on'} disabled={mic.state === 'unavailable'} onClick={mic.toggle}>
                {mic.state === 'on' ? 'Mute' : mic.state === 'unavailable' ? 'No mic' : 'Unmute'}
              </Button>
            </>
          )}
          <ButtonLink to={`/admin/assist/${call.id}`} variant="ghost" size="sm">
            Transcript and copilot
          </ButtonLink>
        </div>
      </Attn>

      {error && (
        <Text size="sm" tone="sec" role="alert">
          {error}
        </Text>
      )}
      {brief.error && !b && (
        <Text size="sm" tone="sec" role="alert">
          The agent's steps are not reachable: {brief.error}
        </Text>
      )}

      {b && b.steps.length > 0 && (
        <Card as="section" aria-label="Agent · do this now" className="night-card">
          <div className="night-caller">
            <Orb state="think" size={26} />
            <Mono size="sm" className="muted">
              Agent · do this now
            </Mono>
          </div>
          {b.workflow && (
            <Text size="xs" tone="sec">
              Following {b.workflow.name}
              {b.workflow.step ? ` · step ${b.workflow.n} of ${b.workflow.of}: ${b.workflow.step}` : ''}
            </Text>
          )}
          <ol className="night-list night-steps">
            {b.steps.map((step, i) => (
              <li key={step.kind + i}>
                <Panel className="night-step">
                  <Text size="sm">
                    <b>{i + 1}.</b> {step.text}
                  </Text>
                  <StepAction step={step} busy={busy} onCall={mine} caseId={b.caseId} run={run} say={say} />
                </Panel>
              </li>
            ))}
          </ol>
          {b.after && (
            <Text size="xs" tone="muted">
              {b.after}
            </Text>
          )}
        </Card>
      )}

      {b && b.alsoOpen.length > 0 && (
        <section aria-label="Also open tonight" className="night-stack">
          <Mono size="sm" className="muted">
            Also open tonight
          </Mono>
          {b.alsoOpen.map((c) => (
            <Card key={c.caseId} to={`/admin/cases/${c.caseId}`} className="night-open">
              <Text size="sm">{c.title}</Text>
              <Pill tone="wait">{c.mark === 'watch' ? 'Watch' : MARK_LABEL.contained}</Pill>
            </Card>
          ))}
        </section>
      )}
    </>
  )
}

type Run = (action: () => Promise<{ ok: boolean; error?: string }>) => Promise<void>

/** The button that does a step: send the code, call the colleague (their phone, recorded on the case), say it on the call. */
function StepAction({ step, busy, onCall, caseId, run, say }: { step: NightStep; busy: boolean; onCall: boolean; caseId: string; run: Run; say: (text: string) => Promise<void> }) {
  switch (step.kind) {
    case 'send_key_box':
      return step.done ? (
        <Pill tone="done">Code sent</Pill>
      ) : (
        <Button variant="brand" size="sm" className="night-start" disabled={busy} onClick={() => void run(() => nightApi.sendKeyBox(caseId))}>
          Send box code by SMS + chat
        </Button>
      )
    case 'call': {
      const first = step.name.split(/\s+/)[0]
      const record = () => void run(() => nightApi.called(caseId, step.personId))
      return step.phone ? (
        <ButtonLink size="sm" className="night-start" to={`tel:${step.phone.replace(/[^+\d]/g, '')}`} onClick={record}>
          {step.called ? `Call ${first} again` : `Call ${first}`}
        </ButtonLink>
      ) : (
        <Button size="sm" className="night-start" disabled={busy} onClick={record}>
          {step.called ? `Called ${first}` : `I called ${first}`}
        </Button>
      )
    }
    case 'tell_guest':
      return onCall ? (
        <Button size="sm" className="night-start" disabled={busy} onClick={() => void say(step.say)}>
          Say it on the call
        </Button>
      ) : null
  }
}
