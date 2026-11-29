// The case's jobs (design/screens/Admin-Ticket, right column: "Handed to
// teams") and the form to hand more work to a team. Props only.
import { useState, type FormEvent } from 'react'
import type { JobDraft } from '../../../domain/events'
import { whereIsJob, type PlaceBook } from '../../../domain/places'
import { teamLabel } from '../../../domain/teams'
import { Avatar, Button, Display, Icon, Input, JobStatusPill, Panel, Scope, Select, Text } from '../../ui'
import type { Person, Stay } from './data'
import { isOverdue, type JobRow } from './logic/jobs'
import { JOB_KIND } from './logic/labels'
import { clockTime } from './logic/time'

export type CaseJobsProps = {
  jobs: JobRow[]
  people: Map<string, Person>
  teams: Person[]
  stay: Stay | undefined
  /** To say where each job is. */
  places: PlaceBook
  now: Date
  canOpenJob: boolean
  busy: boolean
  /** Resolves true when the job was opened; the form stays open (with what was typed) otherwise. */
  onOpenJob(job: JobDraft): Promise<boolean>
}

export function CaseJobs({ jobs, people, teams, stay, places, now, canOpenJob, busy, onOpenJob }: CaseJobsProps) {
  const [open, setOpen] = useState(false)
  return (
    <section aria-labelledby="case-jobs" className="adm-side-section adm-stack-12">
      <div className="adm-between">
        <span className="adm-row-8">
          <Display size={20} as="h2" id="case-jobs" style={{ fontSize: 14, fontWeight: 600 }}>
            Handed to teams
          </Display>
          <span className="adm-count-pill">{jobs.length}</span>
        </span>
        {canOpenJob && stay && !open && (
          <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
            + Hand to team
          </Button>
        )}
      </div>
      {open && stay && (
        <HandToTeamForm
          teams={teams}
          stay={stay}
          busy={busy}
          onCancel={() => setOpen(false)}
          onSubmit={async (job) => {
            if (await onOpenJob(job)) setOpen(false)
          }}
        />
      )}
      {jobs.length === 0 && (
        <Text size="sm" tone="muted">
          No jobs yet.
        </Text>
      )}
      <ul className="adm-stack-8 adm-plain" aria-label="Jobs">
        {jobs.map((j) => {
          const holder = j.held_by_id ? people.get(j.held_by_id)?.name : null
          return (
            <li key={j.id}>
              <div className="adm-job-row" aria-label={`${j.id}: ${j.title}`}>
                <div className="adm-between">
                  <span className="adm-row-6">
                    <Scope scope={j.scope} />
                    <Text size="xs" tone="muted">
                      · {j.id}
                    </Text>
                  </span>
                  <JobStatusPill status={j.status} overdue={isOverdue(j, now)} waitingFor={j.waiting_for} />
                </div>
                <span style={{ fontWeight: 550, fontSize: 14, lineHeight: 1.35 }}>{j.title}</span>
                <div className="adm-row-8 adm-wrap">
                  <Text size="xs" className="adm-row-6">
                    {holder ? (
                      <>
                        <Avatar name={holder} size="xs" />
                        <span>{holder}</span>
                      </>
                    ) : (
                      <Text size="xs" tone="muted">
                        Not taken yet
                      </Text>
                    )}
                  </Text>
                  <Text size="xs" tone="muted">
                    · {teamLabel(people.get(j.handed_to_id)?.name ?? j.handed_to_id)}
                  </Text>
                </div>
                <div className="adm-row-6">
                  <Icon name="clock" size={12} />
                  <Text size="xs" tone="muted">
                    {JOB_KIND[j.kind]} · {whereIsJob(j, places)} · {j.status === 'cancelled' ? `cancelled ${j.cancelled_at ? clockTime(j.cancelled_at) : ''}` : `due ${clockTime(j.due_at)}`}
                  </Text>
                </div>
                {j.status === 'cancelled' && j.cancel_reason && (
                  <Text size="xs" tone="sec">
                    Cancelled: {j.cancel_reason}
                  </Text>
                )}
                {j.details && (
                  <details className="adm-disclosure-inline">
                    <summary className="adm-disclosure-summary t-xs muted">
                      <span>Job details</span>
                      <Icon name="chevron" size={12} />
                    </summary>
                    <Text size="xs" tone="sec" className="adm-measure" style={{ marginTop: 6 }}>
                      {j.details}
                    </Text>
                  </details>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// A move is never opened by hand: the agent prepares its options (src/domain/moves).
const KINDS = Object.entries(JOB_KIND)
  .filter(([value]) => value !== 'move')
  .map(([value, label]) => ({ value, label }))
const URGENCIES = [
  { value: 'urgent', label: 'Urgent · at once' },
  { value: 'high', label: 'High · within 2 h' },
  { value: 'medium', label: 'Medium · today' },
  { value: 'low', label: 'Low · within 24 h' },
]

function HandToTeamForm({ teams, stay, busy, onCancel, onSubmit }: { teams: Person[]; stay: Stay; busy: boolean; onCancel(): void; onSubmit(job: JobDraft): Promise<void> | void }) {
  const teamOptions = teams.map((t) => ({ value: t.id, label: teamLabel(t.name) }))
  const [title, setTitle] = useState('')
  const [touched, setTouched] = useState(false)
  const [teamId, setTeamId] = useState(teamOptions[0]?.value ?? '')
  const [kind, setKind] = useState<JobDraft['kind']>('repair')
  const [urgency, setUrgency] = useState<JobDraft['urgency']>('high')
  const [scope, setScope] = useState<'reservation' | 'unit'>('unit')
  const titleError = touched && !title.trim() ? 'Please describe what needs doing.' : undefined

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (!title.trim() || !teamId) return
    onSubmit({
      kind,
      title: title.trim(),
      handedToId: teamId,
      urgency,
      target: scope === 'unit' ? { scope: 'unit', unitId: stay.unitId } : { scope: 'reservation', reservationId: stay.id },
    })
  }

  return (
    <Panel as="section" aria-label="Hand to team" className="adm-job adm-job-form">
      <form className="adm-stack-8" onSubmit={submit} noValidate>
        <Input
          label="What needs doing"
          size="sm"
          value={title}
          error={titleError}
          onBlur={() => setTouched(true)}
          onChange={(e) => setTitle(e.target.value)}
          required
        />
        <Select label="Team" size="sm" options={teamOptions} value={teamId} onChange={(e) => setTeamId(e.target.value)} />
        <Select label="Kind" size="sm" options={KINDS} value={kind} onChange={(e) => setKind(e.target.value as JobDraft['kind'])} />
        <Select label="Urgency" size="sm" options={URGENCIES} value={urgency} onChange={(e) => setUrgency(e.target.value as JobDraft['urgency'])} />
        <Select
          label="Covers"
          size="sm"
          options={[
            { value: 'unit', label: `The unit · ${stay.unitName}` },
            { value: 'reservation', label: `This reservation · ${stay.guestName}` },
          ]}
          value={scope}
          onChange={(e) => setScope(e.target.value as 'reservation' | 'unit')}
        />
        <div className="adm-between">
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" size="sm" variant="primary" disabled={busy || !title.trim()}>
            Open job
          </Button>
        </div>
      </form>
    </Panel>
  )
}
