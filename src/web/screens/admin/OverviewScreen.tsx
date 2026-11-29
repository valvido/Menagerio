import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { ApiError, send, type EventToSend } from '../../api'
import { mayTalkToGuests } from '../../../domain/teams'
import { ButtonLabel, Card, CaseStatusPill, Display, Icon, Input, Mono, Orb, Panel, Pill, Row, Tag, Text, TextLink, UrgencyPill } from '../../ui'
import { useAgents } from './agentData'
import { callsApi } from './callsApi'
import { useAdmin, type AdminData } from './data'
import { urgentCardActions } from './logic/caseActions'
import { agentOnlyCount, caseDueAt, casesForDesk, casesInProgress, matchesSearch, needsYouToday, urgentNow, type CaseRow, type JobRow } from './logic/cases'
import { doubleBookingLine, nightsRange, shortDay, type DoubleBookingAlert } from './logic/doubleBookings'
import { isOverdue } from './logic/jobs'
import { NEEDS_YOU_REASON } from './logic/labels'
import { ago, dayAndTime, dueLabel } from './logic/time'
import { openDraft } from './logic/timeline'
import { nightApi } from './nightApi'
import { UrgentCard } from './UrgentCard'

/** Overview (design/screens/Admin-Today): what is urgent, what needs you today, what is in progress. Nothing else. */
export function OverviewScreen() {
  const data = useAdmin()
  const { me, now } = data
  const [query, setQuery] = useState('')
  const stayOf = (c: CaseRow) => (c.reservation_resource_id ? data.stays.get(c.reservation_resource_id) : undefined)
  const found = (c: CaseRow) => matchesSearch(c, stayOf(c), query)
  const q = query.trim().toLowerCase()
  const mine = casesForDesk(me.desk, me.teamId, data)
  const urgent = urgentNow(mine, now).filter(found)
  const today = needsYouToday(mine, now).filter(found)
  const working = casesInProgress(mine).filter(found)
  const doubleBookings = data.doubleBookings.filter((a) => !q || `${a.unitName} ${a.bookings.map((b) => b.guestName).join(' ')}`.toLowerCase().includes(q))
  const lateJobs = data.jobs
    .filter((j) => isOverdue(j, now) && (mayTalkToGuests(me.desk) || j.handed_to_id === me.teamId))
    .filter((j) => !q || `${j.id} ${j.title}`.toLowerCase().includes(q))
    .sort((a, b) => a.due_at.localeCompare(b.due_at))
  const nothingToday = today.length + doubleBookings.length + lateJobs.length === 0

  return (
    <div className="adm-today">
      <header className="adm-today-head">
        {/* The page's title for screen readers; the design shows none, the sidebar already says where you are. */}
        <h1 className="ui-vh">Overview</h1>
        <Mono size="sm" className="muted">
          {dayAndTime(now)} · Berlin
        </Mono>
        <Input
          className="adm-today-search"
          label="Search"
          hideLabel
          size="sm"
          type="search"
          placeholder="Search cases, guests, units"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </header>

      {urgent.length > 0 && (
        <section aria-labelledby="urgent-now" className="adm-stack-12">
          <div className="adm-section-head">
            <Display size={32} id="urgent-now" as="h2" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="adm-urgent-dot" aria-hidden="true" />
              Urgent now
            </Display>
            <Text size="sm" tone="muted">
              {urgent.length} {urgent.length === 1 ? 'guest' : 'guests'} waiting on you
            </Text>
          </div>
          <div className="adm-stack-12">
            {urgent.map((c) => (
              <UrgentNow key={c.id} c={c} data={data} />
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="needs-you-today" className="adm-stack-12">
        <div className="adm-section-head">
          <Display size={32} id="needs-you-today" as="h2">
            Needs you today
          </Display>
          <TextLink to="/admin/conversations">Open the Inbox</TextLink>
        </div>
        {nothingToday ? (
          <Text tone="sec">{urgent.length ? 'Nothing else needs you today.' : 'Nothing needs you today. The agent is handling everything.'}</Text>
        ) : (
          <ul className="adm-today-cards" aria-label="Needs you today">
            {today.map((c) => (
              <NeedsYouCard key={c.id} c={c} data={data} />
            ))}
            {doubleBookings.map((a) => (
              <DoubleBookingCard key={a.id} a={a} />
            ))}
            {lateJobs.map((j) => (
              <LateJobCard key={j.id} job={j} data={data} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="in-progress" className="adm-stack-12">
        <div className="adm-section-head">
          <Display size={32} id="in-progress" as="h2">
            Cases in progress
          </Display>
          <TextLink to="/admin/cases/all">All cases</TextLink>
        </div>
        <CaseTable cases={working} data={data} />
      </section>

      <AgentLine n={agentOnlyCount(mine)} link={mayTalkToGuests(me.desk)} />
    </div>
  )
}

const ERRORS: Record<ApiError['reason'], string> = {
  forbidden: 'That is not possible on this case any more. Someone else may have taken it over.',
  signed_out: 'Your session has ended. Sign in again.',
  unavailable: 'The server could not be reached. Try again.',
  invalid: 'That did not go through.',
}

/** An Urgent now card, wired to casework: the same events the case screen sends, so the timeline records them as yours. */
function UrgentNow({ c, data }: { c: CaseRow; data: AdminData }) {
  const { held } = useAgents()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const stay = c.reservation_resource_id ? data.stays.get(c.reservation_resource_id) : undefined
  const actions = urgentCardActions(c, data.me, held)
  const draft = openDraft(data.messages.filter((m) => m.case_id === c.id))
  const wait =
    c.urgency === 'urgent'
      ? `${actions.atDoor ? 'waiting outside' : 'waiting'} · ${ago(c.created_at, data.now).replace(/ ago$/, '')}`
      : dueLabel(caseDueAt(c), data.now)

  async function act(doIt: () => Promise<string | null>) {
    setBusy(true)
    setError(null)
    try {
      setError(await doIt())
    } catch (e) {
      setError(e instanceof ApiError ? ERRORS[e.reason] : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }
  /** Sends one event to casework; its refusal shows when it turned it down. */
  const run = (event: EventToSend) =>
    act(async () => {
      const outcome = await send(event)
      return (outcome as { refused?: { reason: string } }).refused?.reason ?? null
    })

  return (
    <UrgentCard
      c={c}
      guestName={stay?.guestName ?? null}
      unitName={stay?.unitName ?? null}
      wait={wait}
      actions={actions}
      draft={draft ? { id: draft.id, body: draft.body } : null}
      busy={busy}
      error={error}
      onApprove={(actionId) => void run({ type: 'action.approved', actionId })}
      onTakeOver={() => void run({ type: 'staff.tookOver', caseId: c.id })}
      onKeyBox={() =>
        void act(async () => {
          const answer = await nightApi.sendKeyBox(c.id)
          return answer.ok ? null : answer.error
        })
      }
      onCallGuest={() =>
        void act(async () => {
          const answer = await callsApi.dial(c.id)
          if (!answer.ok) return answer.error
          void navigate(`/admin/assist/${answer.value.call.id}`)
          return null
        })
      }
      // Sending a draft or writing takes the conversation over from the agent (casework does it in the same step).
      onSend={(text, d) =>
        void run(d ? { type: 'draft.sent', caseId: c.id, draftId: d.id, ...(d.edited ? { edited: text } : {}) } : { type: 'staff.said', caseId: c.id, text })
      }
    />
  )
}

type TodayCardProps = { to: string; label: string; reason: string; due: string; late: boolean; title: string; text: string | null; meta: string; pill: ReactNode; open: string }

/** A card in Needs you today; the whole card is a link. */
function TodayCard(props: TodayCardProps) {
  return (
    <li>
      <Card to={props.to} className="adm-today-card" aria-label={props.label}>
        <div className="adm-between">
          <Pill tone="needs">{props.reason}</Pill>
          <Text size="sm" tone={props.late ? 'default' : 'muted'} style={props.late ? { fontWeight: 600 } : undefined}>
            {props.due}
          </Text>
        </div>
        <Display size={24} as="h3">
          {props.title}
        </Display>
        {props.text && (
          <Text as="p" size="sm" tone="sec" className="adm-clamp">
            {props.text}
          </Text>
        )}
        <Text size="xs" tone="muted">
          {props.meta}
        </Text>
        <div className="adm-row-8 adm-wrap" style={{ marginTop: 'auto' }}>
          {props.pill}
          <ButtonLabel variant="brand" size="sm">
            {props.open}
          </ButtonLabel>
        </div>
      </Card>
    </li>
  )
}

function NeedsYouCard({ c, data }: { c: CaseRow; data: AdminData }) {
  const stay = c.reservation_resource_id ? data.stays.get(c.reservation_resource_id) : undefined
  const due = caseDueAt(c)
  return (
    <TodayCard
      to={`/admin/cases/${c.id}`}
      label={`Open ${c.id}: ${c.title}`}
      reason={c.needs_you_reason ? NEEDS_YOU_REASON[c.needs_you_reason] : 'Needs you'}
      due={dueLabel(due, data.now)}
      late={due < data.now}
      title={c.title}
      text={c.handover_note}
      meta={[c.id, stay?.guestName, stay?.unitName].filter(Boolean).join(' · ')}
      pill={<UrgencyPill urgency={c.urgency} />}
      open="Open case"
    />
  )
}

function DoubleBookingCard({ a }: { a: DoubleBookingAlert }) {
  return (
    <TodayCard
      to="/admin/moves"
      label={`Double booking: ${a.unitName}, open moves`}
      reason="Double booking"
      due={`before ${shortDay(a.guideDay)}`}
      late={false}
      title={`${a.unitName} booked twice, ${nightsRange(a.nightsFrom, a.nightsTo)}`}
      text={doubleBookingLine(a)}
      meta={`${a.unitName} · ${a.movesGuestName} moves`}
      pill={<UrgencyPill urgency="high" />}
      open="Open"
    />
  )
}

function LateJobCard({ job, data }: { job: JobRow; data: AdminData }) {
  const team = data.people.get(job.handed_to_id)?.name
  return (
    <TodayCard
      to={`/admin/work/${job.handed_to_id}`}
      label={`Overdue job ${job.id}: ${job.title}`}
      reason="Job overdue"
      due={dueLabel(new Date(job.due_at), data.now).replace(/overdue$/, 'late')}
      late
      title={job.title}
      text={job.details}
      meta={[job.id, team].filter(Boolean).join(' · ')}
      pill={<UrgencyPill urgency={job.urgency} />}
      open="Open job"
    />
  )
}

/** One quiet line: how many cases the agent handles on its own. Links to Agents for those who control the agent. */
function AgentLine({ n, link }: { n: number; link: boolean }) {
  const content = (
    <>
      <Orb state="listen" size={24} />
      <Text size="sm" tone="muted">
        {n === 0 ? 'The agent has no other cases right now.' : `The agent is handling ${n} more ${n === 1 ? 'case' : 'cases'} on its own. Nothing needs you there.`}
      </Text>
      {link && (
        <span style={{ marginLeft: 'auto' }}>
          <Icon name="forward" size={16} />
        </span>
      )}
    </>
  )
  return link ? (
    <Link to="/admin/agents" className="adm-agent-line">
      {content}
    </Link>
  ) : (
    <div className="adm-agent-line">{content}</div>
  )
}

/** A list of cases, each row a link to the case. */
export function CaseTable({ cases, data }: { cases: CaseRow[]; data: AdminData }) {
  if (cases.length === 0) return <Text tone="sec">No cases here.</Text>
  return (
    <Panel className="adm-table">
      {cases.map((c) => {
        const stay = c.reservation_resource_id ? data.stays.get(c.reservation_resource_id) : undefined
        const holder = c.taken_over_by_id ? data.people.get(c.taken_over_by_id)?.name ?? 'A colleague' : 'Agent'
        return (
          <Row key={c.id} to={`/admin/cases/${c.id}`} className="adm-case-row adm-case-row-go">
            <span className="adm-stack-4">
              <span style={{ fontWeight: 500, fontSize: 16 }}>{c.title}</span>
              <Text size="xs" tone="muted">
                {[c.id, stay?.guestName, stay?.unitName].filter(Boolean).join(' · ')}
              </Text>
            </span>
            <span>
              <Tag>{holder}</Tag>
            </span>
            <span>
              <CaseStatusPill status={c.status} />
            </span>
            <Text size="sm" tone="muted">
              {c.status === 'resolved' ? '' : dueLabel(caseDueAt(c), data.now)}
            </Text>
            <span className="muted">
              <Icon name="forward" size={16} />
            </span>
          </Row>
        )
      })}
    </Panel>
  )
}
