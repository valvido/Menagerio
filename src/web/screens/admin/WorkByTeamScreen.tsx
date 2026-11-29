import { useState } from 'react'
import { useParams } from 'react-router'
import { isClosed } from '../../../domain/jobs'
import { whereIsJob } from '../../../domain/places'
import { teamLabel } from '../../../domain/teams'
import { Avatar, Chip, ChipLink, Display, JobStatusPill, Mono, Panel, Scope, scopeLabel, SegmentedToggle, Text } from '../../ui'
import { useAdmin, type AdminData } from './data'
import { DEFAULT_FILTER, isOverdue, openByScope, workByTeam, type BoardFilter, type JobRow } from './logic/jobs'
import { dueLabel } from './logic/time'

const SHOW: { value: BoardFilter['show']; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'not_taken', label: 'Not taken yet' },
  { value: 'all', label: 'All' },
]

/**
 * Work by team (design/screens/Admin-Board): every ticket, in the column of the
 * team it is handed to. The team tabs filter to one team (/admin/work/:teamId),
 * so a link can open one team's work. The board fills the page; each column
 * scrolls through its own tickets.
 */
export function WorkByTeamScreen() {
  const data = useAdmin()
  const [filter, setFilter] = useState<BoardFilter>(DEFAULT_FILTER)
  const { teamId } = useParams()
  const everyTeam = workByTeam(data.jobs, filter, data.now)
  // The team tabs count open tickets whatever the Show filter says.
  const openPerTeam = workByTeam(data.jobs, DEFAULT_FILTER, data.now)
  const columns = everyTeam.filter((c) => teamId === undefined || c.teamId === teamId)
  const scopes = openByScope(data.jobs)
  const open = columns.reduce((n, c) => n + c.open, 0)
  const notTaken = columns.reduce((n, c) => n + c.notTaken, 0)
  const overdue = columns.reduce((n, c) => n + c.overdue, 0)
  const nameOf = (id: string) => teamLabel(data.people.get(id)?.name ?? id)

  // The first case a job serves, to open from the card.
  const caseOf = new Map<string, string>()
  for (const link of data.caseJobs) if (!caseOf.has(link.job_id)) caseOf.set(link.job_id, link.case_id)

  return (
    <div className="adm-page adm-fill">
      <header className="adm-head">
        <div className="adm-stack-8">
          <Mono size="sm" className="muted">
            Tickets are handed to a team, not a person
          </Mono>
          <Display size={40} as="h1">
            {teamId !== undefined ? nameOf(teamId) : 'Work by team'}
          </Display>
        </div>
        <dl className="adm-kpis" aria-label="Totals">
          <div className="adm-kpi">
            <dt>Open</dt>
            <dd>{open}</dd>
          </div>
          <div className="adm-kpi">
            <dt>Not taken yet</dt>
            <dd>{notTaken}</dd>
          </div>
          <div className="adm-kpi" data-alert={overdue > 0 || undefined}>
            <dt>Overdue</dt>
            <dd>{overdue}</dd>
          </div>
        </dl>
      </header>

      <nav aria-label="Teams" className="adm-team-tabs">
        <ChipLink to="/admin/work" current={teamId === undefined} count={openPerTeam.reduce((n, t) => n + t.open, 0)}>
          All teams
        </ChipLink>
        {openPerTeam.map((t) => (
          <ChipLink key={t.teamId} to={`/admin/work/${encodeURIComponent(t.teamId)}`} current={teamId === t.teamId} count={t.open}>
            {nameOf(t.teamId)}
          </ChipLink>
        ))}
      </nav>

      <div className="adm-toolbar">
        <SegmentedToggle<BoardFilter['show']> label="Show" size="sm" value={filter.show} options={SHOW} onChange={(show) => setFilter({ ...filter, show })} />
        <div className="adm-row-8 adm-wrap" role="group" aria-label="Scope">
          <Chip shape="pill" size="sm" selected={filter.scope === 'all'} onClick={() => setFilter({ ...filter, scope: 'all' })}>
            All scopes
          </Chip>
          {(['reservation', 'unit', 'multi_unit'] as const).map((scope) => (
            <Chip key={scope} shape="pill" size="sm" selected={filter.scope === scope} count={scopes[scope]} onClick={() => setFilter({ ...filter, scope })}>
              {scopeLabel(scope)}
            </Chip>
          ))}
        </div>
      </div>

      {columns.length === 0 ? (
        <Panel className="adm-empty-state">
          <Text tone="sec">{teamId !== undefined ? 'This team has no tickets.' : 'No tickets yet.'}</Text>
        </Panel>
      ) : (
        <div className={teamId !== undefined ? 'adm-board is-single' : 'adm-board'}>
          {columns.map((col) => {
            const name = nameOf(col.teamId)
            return (
              <section key={col.teamId} aria-label={name} className="adm-column">
                <header className="adm-column-head">
                  <Text as="h2" size="sm" className="adm-column-title">
                    {name}
                  </Text>
                  <span className="adm-column-n">{col.open}</span>
                  {col.overdue > 0 && <span className="adm-column-alert">{col.overdue} overdue</span>}
                </header>
                <div className="adm-column-cards">
                  {col.jobs.length === 0 && (
                    <Text size="sm" tone="muted" style={{ padding: '4px 6px' }}>
                      Nothing matches.
                    </Text>
                  )}
                  {col.jobs.map((job) => (
                    <JobCard key={job.id} job={job} caseId={caseOf.get(job.id)} data={data} />
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      )}
    </div>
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
