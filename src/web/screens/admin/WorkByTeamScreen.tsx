import { useState } from 'react'
import { useParams } from 'react-router'
import { isClosed } from '../../../domain/jobs'
import { whereIsJob } from '../../../domain/places'
import { teamLabel } from '../../../domain/teams'
import { Avatar, Card, Chip, Display, JobStatusPill, Mono, Panel, Scope, scopeLabel, SegmentedToggle, Text, TextLink } from '../../ui'
import { useAdmin, type AdminData } from './data'
import { DEFAULT_FILTER, isOverdue, openByScope, workByTeam, type BoardFilter, type JobRow } from './logic/jobs'
import { dueLabel } from './logic/time'

const SHOW: { value: BoardFilter['show']; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'not_taken', label: 'Not taken yet' },
  { value: 'all', label: 'All' },
]

/** Work by team (design/screens/Admin-Board): every job, in the column of the team it is handed to; /admin/work/:teamId shows that team only. */
export function WorkByTeamScreen() {
  const data = useAdmin()
  const [filter, setFilter] = useState<BoardFilter>(DEFAULT_FILTER)
  // One team only, opened from the sidebar's Teams.
  const { teamId } = useParams()
  const columns = workByTeam(data.jobs, filter, data.now).filter((c) => teamId === undefined || c.teamId === teamId)
  const scopes = openByScope(data.jobs)
  const open = columns.reduce((n, c) => n + c.open, 0)
  const notTaken = columns.reduce((n, c) => n + c.notTaken, 0)

  // The first case a job serves, to open from the card.
  const caseOf = new Map<string, string>()
  for (const link of data.caseJobs) if (!caseOf.has(link.job_id)) caseOf.set(link.job_id, link.case_id)

  return (
    <>
      <header className="adm-head">
        <div className="adm-stack-8">
          <Mono size="sm" className="muted">
            Jobs are handed to a team, not a person · {open} open · {notTaken} not taken yet
            {teamId !== undefined && (
              <>
                {' · '}
                <TextLink to="/admin/work">All teams</TextLink>
              </>
            )}
          </Mono>
          <Display size={48} as="h1">
            {teamId !== undefined ? teamLabel(data.people.get(teamId)?.name ?? teamId) : 'Work by team'}
          </Display>
        </div>
        <div className="adm-row-8 adm-wrap" role="group" aria-label="Scope">
          <Chip shape="pill" selected={filter.scope === 'all'} onClick={() => setFilter({ ...filter, scope: 'all' })}>
            All scopes
          </Chip>
          {(['reservation', 'unit', 'multi_unit'] as const).map((scope) => (
            <Chip key={scope} shape="pill" selected={filter.scope === scope} count={scopes[scope]} onClick={() => setFilter({ ...filter, scope })}>
              {scopeLabel(scope)}
            </Chip>
          ))}
        </div>
      </header>

      <SegmentedToggle<BoardFilter['show']> label="Show" size="sm" value={filter.show} options={SHOW} onChange={(show) => setFilter({ ...filter, show })} />

      {columns.length === 0 ? (
        <Text tone="sec">No jobs yet.</Text>
      ) : (
        <div className="adm-board">
          {columns.map((col) => {
            const name = teamLabel(data.people.get(col.teamId)?.name ?? col.teamId)
            return (
              <Card as="section" key={col.teamId} aria-label={name} className="adm-column">
                <div className="adm-between" style={{ padding: '4px 6px 8px' }}>
                  <span className="adm-row-8">
                    <Display size={20} as="h2">
                      {name}
                    </Display>
                    <Text size="sm" tone="muted">
                      {col.open}
                    </Text>
                  </span>
                  {col.overdue > 0 && (
                    <Text size="xs" style={{ fontWeight: 600 }}>
                      {col.overdue} overdue
                    </Text>
                  )}
                </div>
                {col.jobs.length === 0 && (
                  <Text size="sm" tone="muted" style={{ padding: '0 6px' }}>
                    Nothing matches.
                  </Text>
                )}
                {col.jobs.map((job) => (
                  <JobCard key={job.id} job={job} caseId={caseOf.get(job.id)} data={data} />
                ))}
              </Card>
            )
          })}
        </div>
      )}
    </>
  )
}

function JobCard({ job, caseId, data }: { job: JobRow; caseId: string | undefined; data: AdminData }) {
  const holder = job.held_by_id ? data.people.get(job.held_by_id)?.name : null
  const overdue = isOverdue(job, data.now)
  return (
    <Panel to={caseId ? `/admin/cases/${caseId}` : undefined} className="adm-job" aria-label={`${job.id}: ${job.title}`}>
      <div className="adm-between">
        <JobStatusPill status={job.status} overdue={overdue} waitingFor={job.waiting_for} />
        <Mono size="sm" className="muted">
          {job.id}
        </Mono>
      </div>
      <span style={{ fontWeight: 500, lineHeight: 1.3 }}>{job.title}</span>
      <span className="adm-row-8 adm-wrap">
        <Scope scope={job.scope} />
        <Text size="sm" tone="sec">
          {whereIsJob(job, data.places)}
        </Text>
      </span>
      <div className="adm-between adm-job-foot">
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
        <Text size="sm" tone={overdue ? 'default' : 'muted'} style={overdue ? { fontWeight: 600 } : undefined}>
          {isClosed(job.status) ? job.status : dueLabel(new Date(job.due_at), data.now)}
        </Text>
      </div>
    </Panel>
  )
}
