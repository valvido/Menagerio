// The morning handover (package 16): the agent drafts one line per case the
// night worked on, marked solved, contained or open, plus the night log. The
// night colleague edits it and hands it to the day shift; the day team then
// confirms it owns each case. Read from the server, again whenever a
// handover is written or confirmed.
import { useState } from 'react'
import { Link } from 'react-router'
import { MARK_LABEL, type Mark } from '../../../domain/night'
import { useLiveQuery } from '../../live'
import { Attn, Button, Card, Display, Mono, Pill, Select, TagBrand, Text, TextArea, type PillProps } from '../../ui'
import { useAdmin } from './data'
import { nightApi, type Handover } from './nightApi'
import './night.css'

const TONE: Record<Mark, PillProps['tone']> = { open: 'needs', contained: 'wait', solved: 'done' }
const MARKS = (['open', 'contained', 'solved'] as const).map((m) => ({ value: m, label: MARK_LABEL[m] }))
const when = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
const clock = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

export function NightHandoverScreen() {
  const data = useAdmin()
  const handover = useLiveQuery<Handover>(
    'night-handover',
    async () => {
      const answer = await nightApi.handover()
      if (!answer.ok) throw new Error(answer.error)
      return answer.value
    },
    [{ table: 'shift_handovers' }, { table: 'shift_handover_cases' }],
  )
  const h = handover.value
  return (
    <div className="night">
      <header className="night-head">
        <Link to="/admin/night" className="night-link">
          ← Night phone
        </Link>
        <Mono size="sm" className="muted">
          {when(data.now.toISOString())}
        </Mono>
      </header>
      {!h ? (
        <Text tone="sec" role={handover.error ? 'alert' : 'status'}>
          {handover.error ? `The handover is not reachable: ${handover.error}` : 'Loading the handover…'}
        </Text>
      ) : h.id ? (
        <Handed handover={h} me={data.me.personId} reload={handover.reload} />
      ) : (
        <Draft key={h.shiftStart} handover={h} reload={handover.reload} />
      )}
    </div>
  )
}

function Title({ handover: h }: { handover: Handover }) {
  return (
    <div className="night-stack">
      <TagBrand>Shift handover</TagBrand>
      <Display size={32} as="h1">
        {h.lines.length === 1 ? '1 case' : `${h.lines.length} cases`} for the day shift
      </Display>
      <Text size="sm" tone="sec">
        {h.from?.name ?? 'The night phone'} → {h.to?.name ?? 'the day shift'} at {clock(h.shiftEnd)}. Each case is marked solved, contained or open.
      </Text>
    </div>
  )
}

function NightLogCard({ handover: h }: { handover: Handover }) {
  const rows: [string, number][] = [
    ['Calls taken', h.log.callsTaken],
    ['Calls to building management', h.log.callsToBuildingManagement],
    ['Updates sent to guests', h.log.updatesToGuests],
  ]
  return (
    <Card as="section" aria-label="Night log" className="night-card">
      <Mono size="sm" className="muted">
        Night log
      </Mono>
      <dl className="night-log">
        {rows.map(([label, n]) => (
          <div key={label}>
            <dt className="t-sm sec">{label}</dt>
            <dd className="t-sm">{n}</dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}

/** The agent's draft: each line editable, then handed to the day shift. */
function Draft({ handover: h, reload }: { handover: Handover; reload: () => void }) {
  const [lines, setLines] = useState(() => h.lines.map((l) => ({ caseId: l.caseId, mark: l.mark, line: l.line })))
  const [toId, setToId] = useState(h.to?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const to = h.team.find((c) => c.id === toId)
  const edit = (caseId: string, change: Partial<{ mark: Mark; line: string }>) =>
    setLines((all) => all.map((l) => (l.caseId === caseId ? { ...l, ...change } : l)))

  return (
    <>
      <Title handover={h} />
      {h.lines.length === 0 && <Text tone="sec">A quiet night: no case had anything happen.</Text>}
      <ol className="night-list night-stack">
        {h.lines.map((l) => {
          const mine = lines.find((x) => x.caseId === l.caseId)!
          const Surface = mine.mark === 'open' ? Attn : Card
          return (
            <li key={l.caseId}>
              <Surface as="article" aria-label={`${l.caseId} ${l.title}`} className="night-card">
                <div className="night-row">
                  <Pill tone={TONE[mine.mark]}>{MARK_LABEL[mine.mark]}</Pill>
                  <Mono size="sm" className="muted">
                    {l.caseId}
                  </Mono>
                </div>
                <Text as="h2" className="night-case-title">
                  {l.title}
                </Text>
                <Select label={`Mark for ${l.caseId}`} hideLabel size="sm" options={MARKS} value={mine.mark} onChange={(e) => edit(l.caseId, { mark: e.target.value as Mark })} />
                <TextArea label={`Line for ${l.caseId}`} hideLabel rows={3} value={mine.line} onChange={(e) => edit(l.caseId, { line: e.target.value })} />
              </Surface>
            </li>
          )
        })}
      </ol>
      <NightLogCard handover={h} />
      <div className="night-foot">
        {!h.to && <Select label="Hand to" options={[{ value: '', label: 'Choose a colleague' }, ...h.team.map((c) => ({ value: c.id, label: c.name }))]} value={toId} onChange={(e) => setToId(e.target.value)} />}
        {error && (
          <Text size="sm" tone="sec" role="alert">
            {error}
          </Text>
        )}
        <Button
          variant="primary"
          size="lg"
          block
          disabled={busy || !to || lines.some((l) => !l.line.trim())}
          onClick={() => {
            setBusy(true)
            setError(null)
            void nightApi
              .handOver({ toId, lines: lines.map((l) => ({ ...l, line: l.line.trim() })) })
              .then((answer) => (answer.ok ? reload() : setError(answer.error)))
              .finally(() => setBusy(false))
          }}
        >
          {to ? `Hand to ${to.name}` : 'Hand over'}
        </Button>
        <Text size="xs" tone="muted" className="night-center">
          In the morning the day team confirms it owns each case.
        </Text>
      </div>
    </>
  )
}

/** As handed: the day team confirms it owns each case. */
function Handed({ handover: h, me, reload }: { handover: Handover; me: string; reload: () => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const open = h.lines.filter((l) => !l.confirmedBy).length
  return (
    <>
      <Title handover={h} />
      <Text size="sm" tone="sec" role="status">
        Handed at {clock(h.handedAt!)}. {open === 0 ? 'The day team owns every case.' : `${open} not confirmed yet.`}
      </Text>
      {error && (
        <Text size="sm" tone="sec" role="alert">
          {error}
        </Text>
      )}
      <ol className="night-list night-stack">
        {h.lines.map((l) => {
          const Surface = l.mark === 'open' ? Attn : Card
          return (
            <li key={l.caseId}>
              <Surface as="article" aria-label={`${l.caseId} ${l.title}`} className="night-card">
                <div className="night-row">
                  <Pill tone={TONE[l.mark]}>{MARK_LABEL[l.mark]}</Pill>
                  <Link to={`/admin/cases/${l.caseId}`} className="mono-sm muted">
                    {l.caseId}
                  </Link>
                </div>
                <Text as="h2" className="night-case-title">
                  {l.title}
                </Text>
                <Text size="sm" tone="sec">
                  {l.line}
                </Text>
                {l.confirmedBy ? (
                  <Text size="xs" tone="sec">
                    ✓ {l.confirmedBy.name} owns it
                  </Text>
                ) : (
                  h.from?.id !== me && (
                    <Button
                      size="sm"
                      className="night-start"
                      disabled={busy !== null}
                      onClick={() => {
                        setBusy(l.caseId)
                        setError(null)
                        void nightApi
                          .confirm(h.id!, l.caseId)
                          .then((answer) => (answer.ok ? reload() : setError(answer.error)))
                          .finally(() => setBusy(null))
                      }}
                    >
                      I own this case
                    </Button>
                  )
                )}
              </Surface>
            </li>
          )
        })}
      </ol>
      <NightLogCard handover={h} />
    </>
  )
}
