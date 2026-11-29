// Live assist: a colleague on a call with a guest while the agent listens and
// helps. The calls and their lines are read live; the copilot panel comes from
// the server (GET /api/calls/:id/assist) and is read again whenever the case's
// timeline, messages or jobs change. The colleague's mic goes through the
// voice module (Gradium); without one, they type what they say.
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { send } from '../../api'
import { canCallDirect, useLine } from '../../line'
import { useLive, useLiveQuery } from '../../live'
import { Card, Display, Mono, Orb, Panel, Tag, Text } from '../../ui'
import { BackTo } from './CaseScreen'
import { callsApi, type Assist } from './callsApi'
import { useAdmin } from './data'
import { LiveAssistView } from './LiveAssistView'
import { useMic } from './useMic'
import { callLength, callToShow, transcript, type CallLineRow, type CallRow } from './logic/calls'
import { EXAMPLE_ASSIST, EXAMPLE_CALL, EXAMPLE_GUEST, EXAMPLE_LENGTH, EXAMPLE_LINES, EXAMPLE_SUMMARY } from './logic/exampleCall'
import { ago } from './logic/time'

export function LiveAssistScreen() {
  const data = useAdmin()
  const { id } = useParams()
  const call = callToShow(data.calls, data.me.personId, id)
  if (!call) return <NoCall />
  return <OpenCall key={call.id} call={call} />
}

const NOOP = () => {}

/**
 * No call on: what Live assist does, the calls that ended (each opens with its
 * summary), and an example call with the copilot filled in, read-only.
 */
function NoCall() {
  const data = useAdmin()
  const ended = data.calls
    .filter((c) => c.status === 'ended')
    .sort((a, b) => (b.ended_at ?? b.rang_at).localeCompare(a.ended_at ?? a.rang_at))
    .slice(0, 6)
  return (
    <div className="adm-page">
      <Card as="section" className="adm-standby" aria-labelledby="standby-title">
        <Orb state="idle" size={44} />
        <span className="adm-stack-4" style={{ flex: 1, minWidth: 240 }}>
          <Display size={24} as="h1" id="standby-title">
            {data.loading ? 'Loading calls…' : 'No call right now'}
          </Display>
          <Text size="sm" tone="sec" role="status">
            When a guest talking to Arbio by voice asks for a person, the call rings here. The copilot listens with you: it translates the guest, suggests what to say,
            follows the playbook and fills in the tickets.
          </Text>
        </span>
      </Card>

      {ended.length > 0 && (
        <section aria-labelledby="recent-calls" className="adm-stack-8">
          <Mono size="sm" className="muted" id="recent-calls">
            Recent calls
          </Mono>
          <ul className="adm-plain adm-recent-calls">
            {ended.map((c) => {
              const stay = data.stays.get(c.reservation_resource_id)
              return (
                <li key={c.id}>
                  <Panel to={`/admin/assist/${c.id}`} className="adm-recent-call">
                    <span className="adm-between">
                      <Text size="sm" style={{ fontWeight: 600 }}>
                        {stay?.guestName ?? 'Guest'}
                      </Text>
                      <Text size="xs" tone="muted">
                        {ago(c.ended_at ?? c.rang_at, data.now)}
                      </Text>
                    </span>
                    <Text size="xs" tone="muted">
                      {[stay?.unitName, c.case_id].filter(Boolean).join(' · ')}
                    </Text>
                    <Text size="sm" tone="sec" className="adm-clamp-2">
                      {c.summary ?? 'No summary.'}
                    </Text>
                  </Panel>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <section aria-labelledby="example-call" className="adm-stack-8">
        <span className="adm-row-8">
          <Mono size="sm" className="muted" id="example-call">
            Example · how a call looks
          </Mono>
          <Tag>Example</Tag>
        </span>
        {/* Read-only: nothing in the example can be clicked or focused. */}
        <div className="adm-example" inert>
          <LiveAssistView
            call={EXAMPLE_CALL}
            guest={EXAMPLE_GUEST}
            mine
            holderName={null}
            lines={EXAMPLE_LINES}
            heard=""
            length={EXAMPLE_LENGTH}
            assist={EXAMPLE_ASSIST}
            summarySoFar={EXAMPLE_SUMMARY}
            sayNext={EXAMPLE_ASSIST.sayNext?.text ?? null}
            mic="on"
            busy={false}
            error={null}
            onAnswer={NOOP}
            onSay={NOOP}
            onSayNext={NOOP}
            onShorter={NOOP}
            onOpenJob={NOOP}
            onEnd={NOOP}
            onMic={NOOP}
          />
        </div>
      </section>
    </div>
  )
}

function OpenCall({ call }: { call: CallRow }) {
  const data = useAdmin()
  const navigate = useNavigate()
  const mine = call.status === 'live' && call.colleague_id === data.me.personId
  const lines = useLive('call_lines', { filter: { call_id: call.id }, order: { column: 'at' } })
  const assist = useLiveQuery<Assist>(
    `assist:${call.id}`,
    async () => {
      const answer = await callsApi.assist(call.id)
      if (!answer.ok) throw new Error(answer.error)
      return answer.value
    },
    [
      { table: 'events', filter: { case_id: call.case_id } },
      { table: 'messages', filter: { case_id: call.case_id } },
      { table: 'case_jobs', filter: { case_id: call.case_id } },
    ],
  )
  const stay = data.stays.get(call.reservation_resource_id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [shortened, setShortened] = useState<{ draftId: string; text: string } | null>(null)
  const draft = assist.value?.sayNext ?? null
  const sayNext = draft ? (shortened?.draftId === draft.draftId ? shortened.text : draft.text) : null

  const run = async (action: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true)
    setError(null)
    try {
      const result = await action()
      if (!result.ok) setError(result.error ?? 'That did not work. Try again.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work. Try again.')
    } finally {
      setBusy(false)
    }
  }
  const say = (text: string, draftId?: string) => run(() => callsApi.say(call.id, { id: crypto.randomUUID(), text, ...(draftId ? { draftId } : {}) }))
  const mic = useMic(mine, (text) => void say(text))

  // Voice to voice: the guest hears this colleague's own voice. Their words are still transcribed, for the copilot.
  const mode = call.voice_mode ?? 'relayed'
  const direct = mine && call.status === 'live' && mode === 'direct' && canCallDirect()
  const line = useLine(direct ? (call.room ?? null) : null, 'colleague')
  const [muted, setMuted] = useState(false)
  const setLineMuted = line.setMuted
  useEffect(() => {
    setLineMuted(muted)
  }, [muted, setLineMuted])
  const switchTo = (next: 'direct' | 'relayed') =>
    void run(async () => {
      // The guest's screen hears it at once; the server keeps it for whoever asks next.
      line.sendMode(next)
      return callsApi.mode(call.id, next)
    })

  const view = (
    <LiveAssistView
      call={call}
      guest={stay ? { name: stay.guestName, unitName: stay.unitName, bookingCode: stay.bookingCode } : null}
      mine={mine}
      holderName={call.status === 'live' && !mine ? (data.people.get(call.colleague_id ?? '')?.name ?? 'A colleague') : null}
      lines={transcript(lines.rows as CallLineRow[], stay?.guestName.split(/\s+/)[0] ?? 'Guest')}
      heard={mic.heard}
      length={useCallLength(call, data.now)}
      assist={assist.value ?? null}
      sayNext={sayNext}
      mic={mic.state}
      busy={busy}
      error={error ?? (assist.error ? `The copilot is not reachable: ${assist.error}` : null)}
      onAnswer={() => {
        mic.start() // from the click, so the browser lets the mic open
        void run(() => callsApi.answer(call.id))
      }}
      onSay={(text) => void say(text)}
      onSayNext={() => draft && sayNext && void say(sayNext, draft.draftId)}
      onShorter={() =>
        draft &&
        sayNext &&
        void run(async () => {
          const answer = await callsApi.shorter(call.id, sayNext)
          if (answer.ok) setShortened({ draftId: draft.draftId, text: answer.value.text })
          return answer
        })
      }
      onOpenJob={(proposalId) => {
        const proposal = assist.value?.proposals.find((p) => p.id === proposalId)
        if (!proposal) return
        void run(async () => {
          const outcome = await send({ type: 'job.opened', caseIds: proposal.caseIds, job: proposal.job })
          assist.reload()
          return outcome.refused ? { ok: false, error: `The job was not opened: ${outcome.refused.reason}` } : { ok: true }
        })
      }}
      onEnd={(handBack) => {
        mic.stop()
        void run(async () => {
          const answer = await callsApi.end(call.id, handBack)
          // Stay on this call once it is over, to read its summary: without an id the screen shows the next call.
          if (answer.ok) navigate(`/admin/assist/${call.id}`, { replace: true })
          return answer
        })
      }}
      onMic={mic.toggle}
      line={
        mine && call.status === 'live'
          ? { mode, state: direct ? line.state : 'off', muted, level: line.level, canDirect: canCallDirect(),
              onSwitch: switchTo,
              // Muted on the line is muted for the copilot too: what is not said is not transcribed.
              onMute: () => {
                setMuted((m) => !m)
                if (mic.state !== 'unavailable') mic.toggle()
              },
            }
          : null
      }
    />
  )
  // An ended call is opened from Recent calls: give a way back to them.
  if (call.status !== 'ended') return view
  return (
    <div className="adm-stack-8">
      <div>
        <BackTo to="/admin/assist" label="Calls" />
      </div>
      {view}
    </div>
  )
}

/** The call's length, ticking every second from when it was answered (on the server's clock, then the browser's). */
function useCallLength(call: CallRow, serverNow: Date): string {
  const [start] = useState(() => Date.now() - (call.answered_at ? Math.max(0, serverNow.getTime() - Date.parse(call.answered_at)) : 0))
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (call.status !== 'live') return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [call.status])
  return callLength(now - start)
}
