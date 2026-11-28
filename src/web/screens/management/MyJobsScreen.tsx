import { ButtonLink, Display, Mono, Text } from '../../ui'
import { useManagement } from './data'
import { JobCard } from './JobCard'
import { FieldLayout, Quiet } from './layouts'
import { allowedFor, fieldRoute, nextLabel, overdue, teamBoard } from './logic/jobs'
import { dayTime } from './logic/time'

/** My jobs (PMApp-Jobs): the field route of whoever is signed in, the jobs they hold, overdue first, then by due time. */
export function MyJobsScreen() {
  const data = useManagement()
  const route = fieldRoute(data.jobs, data.me.personId)
  const late = route.open.filter((j) => overdue(j, data.now)).length
  const notTaken = teamBoard(data.jobs, { teamId: data.me.teamId, me: data.me.personId, colleagues: [] }).notTaken.length

  return (
    <FieldLayout>
      <div className="mg-page">
        <div className="mg-stack-4">
          <Mono size="sm" className="muted">
            {dayTime(data.now)}
          </Mono>
          <Display size={32} as="h1">
            {route.open.length === 1 ? '1 job on you' : `${route.open.length} jobs on you`}
          </Display>
          {late > 0 && <Text style={{ fontWeight: 600 }}>{late} overdue</Text>}
        </div>

        {notTaken > 0 && (
          <div className="mg-between">
            <Text size="sm" tone="sec">
              {notTaken} not taken yet in your team
            </Text>
            <ButtonLink to="/management/team" size="sm" variant="ghost">
              Team board
            </ButtonLink>
          </div>
        )}

        {data.loading && route.open.length === 0 ? (
          <Quiet>Loading your jobs…</Quiet>
        ) : data.error && route.open.length === 0 ? null : route.open.length === 0 ? (
          <Quiet>Nothing on you right now.</Quiet>
        ) : (
          <ul className="mg-list" aria-label="Field route">
            {route.open.map((job) => (
              <li key={job.id}>
                <JobCard job={job} next={nextLabel(job, allowedFor(job, data.me))} />
              </li>
            ))}
          </ul>
        )}

        {route.done.length > 0 && (
          <section className="mg-stack-8" aria-label="Done">
            <Display size={20} as="h2">
              Done
            </Display>
            <ul className="mg-list">
              {route.done.slice(0, 5).map((job) => (
                <li key={job.id}>
                  <JobCard job={job} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </FieldLayout>
  )
}
