import { teamLabel } from '../../../domain/teams'
import { ButtonLink, Card, CaseStatusPill, Display, Inverse, Mono, Panel, Pill, Row, Tag, Text, TextLink, UrgencyPill } from '../../ui'
import { useAdmin, type AdminData } from './data'
import { DoubleBookingBanner } from './DoubleBookingBanner'
import { InsightStats } from './InsightStats'
import { caseDueAt, casesForDesk, casesInProgress, needsYouQueue, overviewCounts, type CaseRow } from './logic/cases'
import { DEFAULT_FILTER, workByTeam } from './logic/jobs'
import { NEEDS_YOU_REASON } from './logic/labels'
import { dayAndTime, dueLabel } from './logic/time'

const NUMBER_WORDS = ['Nothing', 'One case', 'Two cases', 'Three cases', 'Four cases', 'Five cases']

function needsYouHeading(n: number) {
  if (n === 0) return 'Nothing needs you.'
  if (n === 1) return 'One case needs you.'
  return `${NUMBER_WORDS[n] ?? `${n} cases`} need you.`
}

/** Overview (design/screens/Admin-Overview): what needs a person now, and what is being worked on. */
export function OverviewScreen() {
  const data = useAdmin()
  const { me, now } = data
  const mine = casesForDesk(me.desk, me.teamId, data)
  const counts = overviewCounts(mine, me.personId, now)
  const queue = needsYouQueue(mine)
  const working = casesInProgress(mine)
  const teams = workByTeam(data.jobs, DEFAULT_FILTER, now).filter((t) => t.open > 0)
  const gx = me.desk === 'guest_experience'

  return (
    <>
      <header className="adm-head">
        <div className="adm-stack-8">
          <Mono size="sm" className="muted">
            {dayAndTime(now)} · Berlin
          </Mono>
          <Display size={48} as="h1">
            {gx ? 'Cases handed to Guest Experience' : needsYouHeading(counts.needsYou)}
          </Display>
        </div>
      </header>

      <section aria-label="Today" className="adm-stats">
        <Inverse className="adm-stat">
          <Mono size="sm">Needs you</Mono>
          <Display size={48} as="span">
            {counts.needsYou}
          </Display>
          <Text size="sm">{counts.overdue ? `${counts.overdue} past due` : 'none past due'}</Text>
        </Inverse>
        <Card className="adm-stat">
          <Mono size="sm" className="muted">
            Open cases
          </Mono>
          <Display size={48} as="span">
            {counts.open}
          </Display>
          <Text size="sm" tone="sec">
            {counts.withColleague} with a colleague
          </Text>
        </Card>
        <Card className="adm-stat">
          <Mono size="sm" className="muted">
            Yours
          </Mono>
          <Display size={48} as="span">
            {counts.mine}
          </Display>
          <Text size="sm" tone="sec">
            cases you took over
          </Text>
        </Card>
        <Card className="adm-stat">
          <Mono size="sm" className="muted">
            Overdue jobs
          </Mono>
          <Display size={48} as="span">
            {teams.reduce((n, t) => n + t.overdue, 0)}
          </Display>
          <Text size="sm" tone="sec">
            across {teams.length} {teams.length === 1 ? 'team' : 'teams'}
          </Text>
        </Card>
      </section>

      <InsightStats />

      <DoubleBookingBanner alerts={data.doubleBookings} />

      <div className="adm-split">
        <div className="adm-wide">
          {!gx && (
            <section aria-labelledby="needs-you" className="adm-stack-12">
              <div className="adm-section-head">
                <Display size={24} id="needs-you">
                  Needs you
                </Display>
                <TextLink to="/admin/cases">Open queue</TextLink>
              </div>
              {queue.length === 0 ? (
                <Text tone="sec">The agent is handling everything right now.</Text>
              ) : (
                <ul className="adm-cards" aria-label="Needs you queue">
                  {queue.map((c) => (
                    <NeedsYouCard key={c.id} c={c} data={data} />
                  ))}
                </ul>
              )}
            </section>
          )}

          <section aria-labelledby="in-progress" className="adm-stack-12">
            <Display size={24} id="in-progress">
              {gx ? 'Our cases' : 'Cases in progress'}
            </Display>
            <CaseTable cases={gx ? mine.filter((c) => c.status !== 'resolved') : working} data={data} />
          </section>
        </div>

        <aside className="adm-side">
          <Card className="adm-stack-12" style={{ padding: 20 }}>
            <Display size={20}>Team load</Display>
            {teams.length === 0 && <Text tone="sec">No open jobs.</Text>}
            {teams.map((t) => (
              <div key={t.teamId} className="adm-stack-4">
                <div className="adm-between">
                  <Text size="sm">{teamLabel(data.people.get(t.teamId)?.name ?? t.teamId)}</Text>
                  <Text size="sm" tone="muted">
                    {t.open} open{t.overdue ? ` · ${t.overdue} overdue` : ''}
                  </Text>
                </div>
              </div>
            ))}
            <TextLink to="/admin/work">Work by team</TextLink>
          </Card>
        </aside>
      </div>
    </>
  )
}

function NeedsYouCard({ c, data }: { c: CaseRow; data: AdminData }) {
  const stay = c.reservation_resource_id ? data.stays.get(c.reservation_resource_id) : undefined
  const due = caseDueAt(c)
  const late = due < data.now
  return (
    <li>
      <Card as="article" className="adm-needs" aria-label={c.title}>
        <div className="adm-between">
          <Pill tone="needs">{c.needs_you_reason ? NEEDS_YOU_REASON[c.needs_you_reason] : 'Needs you'}</Pill>
          <Text size="xs" tone={late ? 'default' : 'muted'} style={late ? { fontWeight: 600 } : undefined}>
            {dueLabel(due, data.now)}
          </Text>
        </div>
        <Display size={20} as="h3">
          {c.title}
        </Display>
        {c.handover_note && (
          <Text as="p" size="sm" tone="sec" className="adm-clamp">
            {c.handover_note}
          </Text>
        )}
        <Text size="xs" tone="muted">
          {c.id}
          {stay ? ` · ${stay.guestName} · ${stay.unitName}` : ''}
        </Text>
        <div className="adm-row-8">
          <UrgencyPill urgency={c.urgency} />
          <ButtonLink to={`/admin/cases/${c.id}`} size="sm" variant="brand" aria-label={`Open ${c.id}: ${c.title}`}>
            Open case
          </ButtonLink>
        </div>
      </Card>
    </li>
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
          <Row key={c.id} to={`/admin/cases/${c.id}`} className="adm-case-row">
            <span className="adm-stack-2">
              <span style={{ fontWeight: 500 }}>{c.title}</span>
              <Text size="xs" tone="muted">
                {c.id}
                {stay ? ` · ${stay.guestName} · ${stay.unitName}` : ''}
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
          </Row>
        )
      })}
    </Panel>
  )
}
