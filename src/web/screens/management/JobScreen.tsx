import { useParams } from 'react-router'
import { useLive } from '../../live'
import { ButtonLink, Icon, Mono } from '../../ui'
import { BuildingEmailCard } from './BuildingEmailScreen'
import { nameOf, placeOf, useManagement, type CaseRow } from './data'
import { JobReportView } from './JobReportView'
import { JobTrackerView } from './JobTrackerView'
import { FieldLayout, Quiet } from './layouts'
import { allowedFor, overdue, stageTimes } from './logic/jobs'
import { teamLabel } from './logic/labels'
import { useJobChange } from './useJobChange'

function JobHeader({ jobId, back, label }: { jobId: string; back: string; label: string }) {
  return (
    <div className="mg-header">
      <ButtonLink to={back} size="sm" variant="ghost" icon={<Icon name="back" size={16} />}>
        Back
      </ButtonLink>
      <Mono size="sm">
        {jobId} · {label}
      </Mono>
    </div>
  )
}

/** One job, live, with everything the tracker and the report need. */
function useJob(jobId: string) {
  const data = useManagement()
  const job = data.jobs.find((j) => j.id === jobId)
  const events = useLive('events', { filter: { job_id: jobId }, order: { column: 'occurred_at' }, enabled: Boolean(job) })
  return { data, job, events: events.rows }
}

/** Job tracker (PMApp-Job): one job, one tap per step, with times; dispatch info and the cases it serves. */
export function JobScreen() {
  const { jobId = '' } = useParams()
  const { data, job, events } = useJob(jobId)
  const changer = useJobChange()

  let body
  if (!job) body = data.error ? null : <Quiet>{data.loading ? 'Loading the job…' : 'This job is not one of yours or your team’s.'}</Quiet>
  else {
    const members = data.members.filter((m) => m.job_id === job.id)
    body = (
      <>
      <JobTrackerView
        job={job}
        place={placeOf(job, data.places)}
        allowed={allowedFor(job, data.me)}
        teamName={teamLabel(nameOf(data.people, job.handed_to_id) ?? '')}
        holderName={job.held_by_id === data.me.personId ? `${data.me.name} (you)` : nameOf(data.people, job.held_by_id)}
        memberNames={members.map((m) => nameOf(data.people, m.person_id) ?? m.person_id)}
        dispatchedName={nameOf(data.people, job.dispatched_to_id)}
        cases={(data.casesOfJob.get(job.id) ?? []).map((id) => data.cases.get(id)).filter((c): c is CaseRow => c !== undefined)}
        times={stageTimes(events)}
        colleagues={data.colleagues.filter((c) => c.id !== data.me.personId)}
        memberIds={members.map((m) => m.person_id)}
        overdue={overdue(job, data.now)}
        now={data.now}
        busy={changer.busy}
        error={changer.error}
        onChange={(change) => void changer.change(job.id, change)}
      />
      <BuildingEmailCard jobId={job.id} />
      </>
    )
  }
  return <FieldLayout header={<JobHeader jobId={jobId} back="/management" label="Job tracker" />}>{body}</FieldLayout>
}

/** Job report (PMApp-Report): the outcome and what was done; a dispatched repair is checked here. */
export function JobReportScreen() {
  const { jobId = '' } = useParams()
  const { data, job, events } = useJob(jobId)
  const changer = useJobChange()

  let body
  if (!job) body = data.error ? null : <Quiet>{data.loading ? 'Loading the job…' : 'This job is not one of yours or your team’s.'}</Quiet>
  else
    body = (
      <JobReportView
        job={job}
        place={placeOf(job, data.places)}
        allowed={allowedFor(job, data.me)}
        dispatchedName={nameOf(data.people, job.dispatched_to_id)}
        times={stageTimes(events)}
        busy={changer.busy}
        error={changer.error}
        onChange={(change) => changer.change(job.id, change)}
      />
    )
  return <FieldLayout header={<JobHeader jobId={jobId} back={`/management/jobs/${jobId}`} label="Job report" />}>{body}</FieldLayout>
}
