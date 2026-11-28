import type { ReactNode } from 'react'
import { ButtonLink, Card, JobStatusPill, Mono, Text, UrgencyPill } from '../../ui'
import { isClosed } from '../../../domain/jobs'
import { placeOf, useManagement } from './data'
import { overdue, type JobRow } from './logic/jobs'
import { dueLabel } from './logic/time'

/** One job as a card that opens its tracker: urgency, title, where, which cases, and what is next. */
export function JobCard({ job, next, children }: { job: JobRow; next?: string; children?: ReactNode }) {
  const data = useManagement()
  const place = placeOf(job, data.places)
  const late = overdue(job, data.now)
  const cases = data.casesOfJob.get(job.id) ?? []
  return (
    <Card as="article" aria-label={`${job.id}: ${job.title}`} className="mg-card">
      <div className="mg-between">
        <span className="mg-row-8 mg-wrap">
          <UrgencyPill urgency={job.urgency} />
          {(late || job.status !== 'to_do') && <JobStatusPill status={job.status} overdue={late} waitingFor={job.waiting_for} />}
        </span>
        <Mono size="sm" className="muted">
          {job.id}
        </Mono>
      </div>
      <Text as="h3" className="mg-strong" style={{ margin: 0, fontSize: 17 }}>
        {job.title}
      </Text>
      <Text size="sm" tone="sec">
        {place.label}
        {place.detail && ` · ${place.detail}`}
      </Text>
      <Text size="xs" tone="muted">
        {cases.length ? `From case ${cases.join(', ')}` : 'No case linked'} · {isClosed(job.status) ? job.status : dueLabel(job.due_at, data.now)}
      </Text>
      {next && <Text size="sm">Next: {next}</Text>}
      <div className="mg-row-8 mg-wrap" style={{ marginTop: 6 }}>
        <ButtonLink to={`/management/jobs/${job.id}`} size="sm" label={`Open ${job.id}: ${job.title}`}>
          Open job
        </ButtonLink>
        {children}
      </div>
    </Card>
  )
}
