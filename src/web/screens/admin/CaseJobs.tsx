// The case's jobs (design/screens/Admin-Ticket, right column: "Handed to
// teams") and the form to hand more work to a team. Props only.
import { useState, type FormEvent } from 'react'
import type { JobDraft } from '../../../domain/events'
import { whereIsJob, type PlaceBook } from '../../../domain/places'
import { teamLabel } from '../../../domain/teams'
import { Avatar, Button, Display, JobStatusPill, Panel, Scope, Select, Tag, Text, Input } from '../../ui'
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
    <section aria-labelledby="case-jobs" className="adm-stack-8">
      <div className="adm-section-head">
        <Display size={20} id="case-jobs">
          Handed to teams
        </Display>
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
      {jobs.length === 0 && <Text tone="sec">No jobs yet.</Text>}
      <ul className="adm-stack-8 adm-plain" aria-label="Jobs">
        {jobs.map((j) => {
          const holder = j.held_by_id ? people.get(j.held_by_id)?.name : null
          return (
            <li key={j.id}>
              <Panel className="adm-job" aria-label={`${j.id}: ${j.title}`}>
                <div className="adm-between">
                  <Scope scope={j.scope} />
                  <JobStatusPill status={j.status} overdue={isOverdue(j, now)} waitingFor={j.waiting_for} />
                </div>
                <span style={{ fontWeight: 500 }}>{j.title}</span>
                <Text size="sm" tone="sec">
                  {whereIsJob(j, places)}
                </Text>
                <div className="adm-between">
                  <Text size="sm" className="adm-row-8">
                    {holder ? (
                      <>
                        <Avatar name={holder} size="xs" />
                        {holder}
                      </>
                    ) : (
                      <Text tone="muted">Not taken yet</Text>
                    )}
                  </Text>
                  <Tag>{teamLabel(people.get(j.handed_to_id)?.name ?? j.handed_to_id)}</Tag>
                </div>
                <Text size="xs" tone="muted">
                  {j.id} · {JOB_KIND[j.kind]} · {j.status === 'cancelled' ? `cancelled ${j.cancelled_at ? clockTime(j.cancelled_at) : ''}` : `due ${clockTime(j.due_at)}`}
                </Text>
                {j.status === 'cancelled' && j.cancel_reason && <Text size="sm" tone="sec">Cancelled: {j.cancel_reason}</Text>}
              </Panel>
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
  const [teamId, setTeamId] = useState(teamOptions[0]?.value ?? '')
  const [kind, setKind] = useState<JobDraft['kind']>('repair')
  const [urgency, setUrgency] = useState<JobDraft['urgency']>('high')
  const [scope, setScope] = useState<'reservation' | 'unit'>('unit')

  const submit = (e: FormEvent) => {
    e.preventDefault()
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
    <Panel as="section" aria-label="Hand to team" className="adm-job">
      <form className="adm-stack-8" onSubmit={submit}>
        <Input label="What needs doing" value={title} onChange={(e) => setTitle(e.target.value)} required />
        <Select label="Team" options={teamOptions} value={teamId} onChange={(e) => setTeamId(e.target.value)} />
        <Select label="Kind" options={KINDS} value={kind} onChange={(e) => setKind(e.target.value as JobDraft['kind'])} />
        <Select label="Urgency" options={URGENCIES} value={urgency} onChange={(e) => setUrgency(e.target.value as JobDraft['urgency'])} />
        <Select
          label="Covers"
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
