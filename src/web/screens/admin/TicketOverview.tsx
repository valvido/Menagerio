// One ticket (job) in full, opened from its chip on the Cases tracker: who has
// it, where and when, the decision, the report, and every case it serves.
// A modal dialog: focus stays inside, Escape and the backdrop close it. Props only.
import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router'
import { decisionOptionsSchema } from '../../../domain/events'
import { whereIsJob, type PlaceBook } from '../../../domain/places'
import { teamLabel } from '../../../domain/teams'
import { Avatar, Button, Display, Icon, JobStatusPill, Mono, Scope, Text, UrgencyPill } from '../../ui'
import type { Person } from './data'
import { isOverdue, type JobRow } from './logic/jobs'
import { JOB_KIND, JOB_OUTCOME, JOB_STAGE, OWNER_CONSENT } from './logic/labels'
import { dayAndTime, dueLabel } from './logic/time'

/** A case the ticket serves, as the tracker knows it. */
export type ServedCase = { id: string; title: string; guestName: string | null; unitName: string | null }

export type TicketOverviewProps = {
  /** The ticket to show; null keeps the dialog closed. */
  job: JobRow | null
  cases: ServedCase[]
  people: Map<string, Person>
  places: PlaceBook
  now: Date
  onClose(): void
}

const when = (at: string) => dayAndTime(new Date(at))

export function TicketOverview({ job, cases, people, places, now, onClose }: TicketOverviewProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const open = job !== null
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    // Browsers without showModal (and jsdom) still show it, just not as a modal.
    if (open && !dialog.open) {
      if (dialog.showModal) dialog.showModal()
      else dialog.setAttribute('open', '')
    }
    if (!open && dialog.open) {
      if (dialog.close) dialog.close()
      else dialog.removeAttribute('open')
    }
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-labelledby="ticket-title"
      className="adm-ticket-dialog"
      onClose={onClose}
      onClick={(e) => {
        // A click on the backdrop (the dialog itself, outside its panel) closes it.
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {job && <Body job={job} cases={cases} people={people} places={places} now={now} onClose={onClose} />}
    </dialog>
  )
}

function Body({ job, cases, people, places, now, onClose }: TicketOverviewProps & { job: JobRow }) {
  const name = (id: string | null) => (id ? (people.get(id)?.name ?? id) : null)
  const overdue = isOverdue(job, now)
  const holder = name(job.held_by_id)
  const closed = job.status === 'done' || job.status === 'cancelled'
  const options = decisionOptionsSchema.safeParse(job.decision_options)

  return (
    <div className="adm-ticket-panel">
      <header className="adm-between" style={{ alignItems: 'flex-start' }}>
        <div className="adm-stack-8">
          <Mono size="sm" className="muted">
            {job.id} · {JOB_KIND[job.kind]}
          </Mono>
          <Display size={32} as="h2" id="ticket-title">
            {job.title}
          </Display>
        </div>
        <Button variant="ghost" size="sm" icon={<Icon name="close" size={18} />} label="Close" onClick={onClose} />
      </header>

      <div className="adm-row-8 adm-wrap">
        <JobStatusPill status={job.status} overdue={overdue} waitingFor={job.waiting_for} />
        <UrgencyPill urgency={job.urgency} />
        <Scope scope={job.scope} />
      </div>

      {job.details && <Text tone="sec">{job.details}</Text>}

      <Section title="Who and where">
        <Fact label="Team">{teamLabel(name(job.handed_to_id) ?? job.handed_to_id)}</Fact>
        <Fact label="Held by">
          {holder ? (
            <span className="adm-row-8">
              <Avatar name={holder} size="xs" />
              {holder}
            </span>
          ) : (
            <Text tone="muted">Not taken yet</Text>
          )}
        </Fact>
        {job.dispatched_to_id && <Fact label="Done by">{name(job.dispatched_to_id)}</Fact>}
        <Fact label="Where">{whereIsJob(job, places)}</Fact>
        {job.stage && <Fact label="Stage">{JOB_STAGE[job.stage]}</Fact>}
        {job.follows_job_id && <Fact label="Follows">{job.follows_job_id}</Fact>}
      </Section>

      <Section title="When">
        {!closed && (
          <Fact label="Due">
            {when(job.due_at)} · <span style={overdue ? { fontWeight: 600, color: 'var(--danger)' } : undefined}>{dueLabel(new Date(job.due_at), now)}</span>
          </Fact>
        )}
        {job.planned_for && <Fact label="Planned for">{when(job.planned_for)}</Fact>}
        {job.booked_for && <Fact label="Technician booked">{when(job.booked_for)}</Fact>}
        <Fact label="Opened">{when(job.created_at)}</Fact>
        <Fact label="Last change">{when(job.updated_at)}</Fact>
      </Section>

      {options.success && (
        <Section title="Decision">
          <Fact label="Options">
            <ul className="adm-plain adm-stack-4">
              {options.data.map((o) => (
                <li key={o.id}>
                  {o.id === job.decision ? <strong>✓ {o.label}</strong> : o.label}
                  {o.costEur !== undefined && <Text tone="muted"> · €{o.costEur}</Text>}
                  {o.needsOwnerConsent && <Text tone="muted"> · needs owner OK</Text>}
                </li>
              ))}
            </ul>
          </Fact>
          {job.decided_at && (
            <Fact label="Decided">
              {[name(job.decided_by_id), when(job.decided_at)].filter(Boolean).join(' · ')}
            </Fact>
          )}
        </Section>
      )}

      {job.owner_consent && (
        <Section title="Owner">
          <Fact label="Consent">
            {OWNER_CONSENT[job.owner_consent]}
            {job.owner_consent_at && ` · ${when(job.owner_consent_at)}`}
          </Fact>
        </Section>
      )}

      {(job.outcome || job.report || job.checked_at) && (
        <Section title="Report">
          {job.outcome && <Fact label="Outcome">{JOB_OUTCOME[job.outcome]}</Fact>}
          {job.report && <Fact label="Report">{job.report}</Fact>}
          {job.reported_at && <Fact label="Reported">{when(job.reported_at)}</Fact>}
          {job.checked_at && <Fact label="Checked">{[name(job.checked_by_id), when(job.checked_at)].filter(Boolean).join(' · ')}</Fact>}
        </Section>
      )}

      {job.status === 'cancelled' && (
        <Section title="Cancelled">
          {job.cancelled_at && <Fact label="When">{when(job.cancelled_at)}</Fact>}
          {job.cancel_reason && <Fact label="Why">{job.cancel_reason}</Fact>}
        </Section>
      )}

      <section aria-labelledby="ticket-cases" className="adm-stack-8">
        <Text size="xs" tone="muted" id="ticket-cases" className="adm-ticket-section-title">
          {cases.length === 1 ? 'Serves 1 case' : `Serves ${cases.length} cases`}
        </Text>
        <ul className="adm-plain adm-stack-4">
          {cases.map((c) => (
            <li key={c.id}>
              <Link to={`/admin/cases/${c.id}`} className="adm-tracker-title">
                {c.id}: {c.title}
              </Link>
              <Text size="xs" tone="muted">
                {' '}
                · {[c.guestName ?? 'Unverified contact', c.unitName].filter(Boolean).join(' · ')}
              </Text>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="adm-stack-8" aria-label={title}>
      <Text size="xs" tone="muted" className="adm-ticket-section-title">
        {title}
      </Text>
      <dl className="adm-ticket-facts">{children}</dl>
    </section>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  )
}
