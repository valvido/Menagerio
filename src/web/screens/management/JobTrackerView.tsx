import type { JobChange } from '../../../domain/events'
import { isClosed, type JobStage } from '../../../domain/jobs'
import { Button, ButtonLink, Card, CaseStatusPill, Icon, JobStatusPill, Mono, Panel, Text, UrgencyPill } from '../../ui'
import type { CaseRow, Place } from './data'
import { nextStage, OUTCOMES, STAGE_LABEL, STAGES, type ChangeKind, type JobRow } from './logic/jobs'
import { clockTime, dayTime, dueLabel } from './logic/time'
import { ShareJob } from './ShareJob'

export type JobTrackerViewProps = {
  job: JobRow
  place: Place
  allowed: ReadonlySet<ChangeKind>
  teamName: string
  holderName: string | null
  /** Who was asked to join. */
  memberNames: string[]
  dispatchedName: string | null
  /** The cases the job serves that Property Management may see. */
  cases: CaseRow[]
  times: Partial<Record<JobStage, string>>
  colleagues: readonly { id: string; name: string }[]
  memberIds: readonly string[]
  overdue: boolean
  now: Date
  busy: boolean
  error: string | null
  onChange: (change: JobChange) => void
}

/** The job tracker (PMApp-Job) on its own: takes props, reaches no module. */
export function JobTrackerView(props: JobTrackerViewProps) {
  const { job, allowed, busy } = props
  const next = nextStage(job, allowed)
  // The step to do next; past the last one when the visit is done.
  const current = job.stage === null ? 0 : STAGES.indexOf(job.stage) + 1
  const outcome = OUTCOMES.find((o) => o.value === job.outcome)?.label

  return (
    <div className="mg-page">
      <div className="mg-row-8 mg-wrap">
        <UrgencyPill urgency={job.urgency} />
        <JobStatusPill status={job.status} overdue={props.overdue} waitingFor={job.waiting_for} />
        <Text size="xs" tone="muted">
          {isClosed(job.status) ? job.status : `${dueLabel(job.due_at, props.now)} · ${dayTime(job.due_at)}`}
        </Text>
      </div>
      <div className="mg-stack-4">
        <h1 className="disp d-32" style={{ margin: 0 }}>
          {job.title}
        </h1>
        <Text tone="sec">
          {props.place.label}
          {props.place.detail && ` · ${props.place.detail}`}
        </Text>
        {job.details && <Text size="sm">{job.details}</Text>}
      </div>

      <Panel className="mg-card" aria-label="Who">
        <Text size="sm">
          Held by <strong>{props.holderName ?? 'nobody yet'}</strong>
          {props.memberNames.length > 0 && ` · with ${props.memberNames.join(', ')}`}
        </Text>
        <Text size="sm" tone="sec">
          Handed to {props.teamName}
        </Text>
        {props.dispatchedName && (
          <Text size="sm">
            Dispatched to <strong>{props.dispatchedName}</strong>
            {job.booked_for ? ` · booked for ${dayTime(job.booked_for)}` : ' · not booked yet'}
          </Text>
        )}
        {job.checked_at && <Text size="sm">Checked {dayTime(job.checked_at)}</Text>}
      </Panel>

      {props.error && (
        <Text role="alert" style={{ fontWeight: 600 }}>
          {props.error}
        </Text>
      )}

      {allowed.has('take') && (
        <Button variant="primary" block disabled={busy} onClick={() => props.onChange({ kind: 'take' })}>
          Take this job
        </Button>
      )}

      {job.held_by_id && (
        <section className="mg-stack-8" aria-labelledby="progress">
          <h2 className="disp d-20" id="progress" style={{ margin: 0 }}>
            {allowed.has('report') ? 'Your progress' : 'Progress'}
          </h2>
          <ol className="mg-steps">
            {STAGES.map((stage, i) => {
              const state = i < current ? 'done' : i === current ? 'current' : 'later'
              return (
                <li key={stage} className="mg-step" data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
                  <span className="mg-step-dot" aria-hidden="true">
                    {state === 'done' ? <Icon name="check" size={14} /> : i + 1}
                  </span>
                  <Text style={{ fontWeight: state === 'current' ? 600 : 400 }} tone={state === 'later' ? 'muted' : 'default'}>
                    {STAGE_LABEL[stage]}
                  </Text>
                  <Mono size="sm" className="muted">
                    {props.times[stage] ? clockTime(props.times[stage]) : state === 'current' ? 'now' : ''}
                  </Mono>
                </li>
              )
            })}
          </ol>
        </section>
      )}

      {next && (
        <Button variant="brand" size="lg" block disabled={busy} onClick={() => props.onChange({ kind: 'stage', stage: next.stage })}>
          {next.action}
        </Button>
      )}
      {allowed.has('report') && !isClosed(job.status) && (
        <ButtonLink to={`/management/jobs/${job.id}/report`} block variant={next ? 'secondary' : 'primary'}>
          Write job report
        </ButtonLink>
      )}
      {job.dispatched_to_id && allowed.has('check') && (
        <Button variant="primary" block disabled={busy} onClick={() => props.onChange({ kind: 'check' })}>
          Checked: the work is done
        </Button>
      )}

      {outcome && (
        <Card className="mg-card" aria-label="Job report">
          <Text className="mg-strong">Report: {outcome}</Text>
          {job.report && <Text size="sm">{job.report}</Text>}
          {job.reported_at && (
            <Text size="xs" tone="muted">
              {dayTime(job.reported_at)}
            </Text>
          )}
        </Card>
      )}

      {(allowed.has('handOver') || allowed.has('askToJoin')) && (
        <Card className="mg-card">
          <h2 className="disp d-20" style={{ margin: 0 }}>
            Share this job
          </h2>
          <Text size="xs" tone="muted">
            Hand it to a colleague, or ask them to join. Your team sees every hand-off.
          </Text>
          <ShareJob job={job} allowed={allowed} colleagues={props.colleagues} memberIds={props.memberIds} busy={busy} onChange={props.onChange} />
        </Card>
      )}

      <section className="mg-stack-8" aria-labelledby="cases">
        <h2 className="disp d-20" id="cases" style={{ margin: 0 }}>
          {props.cases.length === 1 ? 'The case it serves' : 'The cases it serves'}
        </h2>
        {props.cases.length === 0 ? (
          <Text size="sm" tone="sec">
            No guest case. Guest Communication talks to guests; agree times and money with the team first.
          </Text>
        ) : (
          <ul className="mg-list">
            {props.cases.map((c) => (
              <li key={c.id}>
                <Panel className="mg-card" aria-label={`Case ${c.id}`}>
                  <div className="mg-between">
                    <Mono size="sm" className="muted">
                      {c.id}
                    </Mono>
                    <CaseStatusPill status={c.status} />
                  </div>
                  <Text className="mg-strong">{c.title}</Text>
                  {c.handover_note && (
                    <Text size="sm" tone="sec">
                      {c.handover_note}
                    </Text>
                  )}
                </Panel>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
