import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { buildingName, type PlaceBook } from '../../../domain/places'
import { teamLabel } from '../../../domain/teams'
import { Avatar, Card, Chip, Display, Input, jobStatusLook, Mono, Panel, Pill, SegmentedToggle, Select, TagButton, Text, UrgencyPill } from '../../ui'
import { useAdmin, type Person } from './data'
import type { JobRow } from './logic/jobs'
import { TicketOverview } from './TicketOverview'
import { NEEDS_YOU_REASON } from './logic/labels'
import { ago, clockTime } from './logic/time'
import {
  ALL_CURRENT,
  boardColumns,
  filterCases,
  filterChoices,
  PROGRESS_LABEL,
  STAGE_LABEL,
  trackCases,
  withGroups,
  type Building,
  type CaseGroup,
  type Stage,
  type StayPlace,
  type Ticket,
  type TrackedCase,
  type TrackerFilter,
  type TrackerItem,
} from './logic/tracker'

type View = 'board' | 'list'

/** The Cases tracker (Nav-Admin "Cases", in the style of Admin-Board): every case by stage, live. */
export function CasesTrackerScreen() {
  const data = useAdmin()
  const buildings = useMemo(
    () =>
      data.places.properties
        .filter((p) => p.layer !== 'city')
        .map((p): Building => ({ id: p.resource_id, pmsId: p.pms_id, ref: p.id_reference, name: buildingName(p.resource_id, data.places) })),
    [data.places],
  )
  const cases = useMemo(() => {
    const buildingOfUnit = new Map(data.places.units.map((u) => [u.resource_id, u.parent_pms_id]))
    const stays = new Map([...data.stays].map(([id, s]): [string, StayPlace] => [id, { ...s, buildingPmsId: buildingOfUnit.get(s.unitId) ?? null }]))
    return trackCases({ cases: data.cases, jobs: data.jobs, caseJobs: data.caseJobs, stays, buildings, now: data.now })
  }, [data.cases, data.jobs, data.caseJobs, data.stays, data.places, buildings, data.now])
  const jobs = useMemo(() => new Map(data.jobs.map((j) => [j.id, j])), [data.jobs])
  return <CasesTracker cases={cases} jobs={jobs} places={data.places} people={data.people} buildings={buildings} me={data.me.personId} now={data.now} />
}

export type CasesTrackerProps = {
  cases: TrackedCase[]
  /** Every job by id: a ticket chip opens its job in full. */
  jobs: Map<string, JobRow>
  /** To say where a job is. */
  places: PlaceBook
  people: Map<string, Person>
  buildings: Building[]
  me: string
  now: Date
}

type Names = {
  person(id: string): string
  team(id: string): string
  building(id: string | null): { name: string; ref: string } | null
}

/** The tracker itself: takes the tracked cases, keeps the view and filters. */
export function CasesTracker({ cases, jobs, places, people, buildings, me, now }: CasesTrackerProps) {
  const [view, setView] = useState<View>('board')
  const [openTicket, setOpenTicket] = useState<string | null>(null)
  const [grouped, setGrouped] = useState(true)
  const [filter, setFilter] = useState<TrackerFilter>(ALL_CURRENT)
  const shown = filterCases(cases, filter)
  const open = cases.filter((c) => c.stage !== 'resolved' && c.stage !== 'resolved_today').length
  const needsYou = cases.filter((c) => c.stage === 'needs_you').length
  const byId = new Map(buildings.map((b) => [b.id, b]))
  const names: Names = {
    person: (id) => (id === me ? 'You' : (people.get(id)?.name ?? 'A colleague')),
    team: (id) => teamLabel(people.get(id)?.name ?? id),
    building: (id) => (id ? (byId.get(id) ?? null) : null),
  }
  const ctx = { names, now, grouped, onOpenTicket: setOpenTicket }
  const ticketJob = openTicket ? (jobs.get(openTicket) ?? null) : null
  // Every case the ticket serves, also ones the filters hide.
  const served = ticketJob ? cases.filter((c) => c.tickets.some((t) => t.id === ticketJob.id)) : []

  return (
    <>
      <header className="adm-head">
        <div className="adm-stack-8">
          <Mono size="sm" className="muted">
            Every guest problem, live · {open} open · {needsYou} with a person
          </Mono>
          <Display size={48} as="h1">
            Cases
          </Display>
        </div>
        <div className="adm-row-8 adm-wrap">
          <Chip shape="pill" selected={grouped} onClick={() => setGrouped(!grouped)}>
            Group by building
          </Chip>
          <SegmentedToggle<View>
            label="View"
            size="sm"
            value={view}
            onChange={setView}
            options={[
              { value: 'board', label: 'Board' },
              { value: 'list', label: 'List' },
            ]}
          />
        </div>
      </header>

      <Filters cases={cases} filter={filter} onChange={setFilter} names={names} me={me} />

      {view === 'board' ? <Board cases={shown} {...ctx} /> : <List cases={shown} {...ctx} />}

      <TicketOverview job={ticketJob} cases={served} people={people} places={places} now={now} onClose={() => setOpenTicket(null)} />
    </>
  )
}

const ANY = ''
const STAGE_CHOICES: { value: TrackerFilter['stage']; label: string }[] = [
  { value: 'current', label: 'Open and resolved today' },
  ...(['needs_you', 'agent', 'team', 'guest', 'resolved_today', 'resolved'] as const).map((s) => ({ value: s, label: STAGE_LABEL[s] })),
  { value: 'all', label: 'All, also resolved earlier' },
]
const URGENCIES = [
  { value: 'urgent', label: 'Urgent' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
]

function Filters({ cases, filter, onChange, names, me }: { cases: TrackedCase[]; filter: TrackerFilter; onChange(f: TrackerFilter): void; names: Names; me: string }) {
  const choices = filterChoices(cases)
  const set = (patch: Partial<TrackerFilter>) => onChange({ ...filter, ...patch })
  const orNull = (v: string) => (v === ANY ? null : v)
  const any = (label: string) => [{ value: ANY, label }]
  return (
    <div role="search" className="adm-filters" aria-label="Filter cases">
      <Input
        size="sm"
        type="search"
        label="Guest or booking code"
        placeholder="Name or booking code"
        value={filter.query}
        onChange={(e) => set({ query: e.target.value })}
      />
      <Select size="sm" label="Status" options={STAGE_CHOICES} value={filter.stage} onChange={(e) => set({ stage: e.target.value as TrackerFilter['stage'] })} />
      <Select
        size="sm"
        label="Team"
        options={[...any('Any team'), ...choices.teamIds.map((id) => ({ value: id, label: names.team(id) }))]}
        value={filter.teamId ?? ANY}
        onChange={(e) => set({ teamId: orNull(e.target.value) })}
      />
      <Select
        size="sm"
        label="Building"
        options={[
          ...any('Any building'),
          ...choices.buildingIds.map((id) => {
            const b = names.building(id)
            return { value: id, label: b ? `${b.name} · ${b.ref}` : id }
          }),
        ]}
        value={filter.buildingId ?? ANY}
        onChange={(e) => set({ buildingId: orNull(e.target.value) })}
      />
      <Select
        size="sm"
        label="Apartment"
        options={[...any('Any apartment'), ...choices.units.map((u) => ({ value: u.id, label: u.name }))]}
        value={filter.unitId ?? ANY}
        onChange={(e) => set({ unitId: orNull(e.target.value) })}
      />
      <Select
        size="sm"
        label="Urgency"
        options={[...any('Any urgency'), ...URGENCIES]}
        value={filter.urgency ?? ANY}
        onChange={(e) => set({ urgency: orNull(e.target.value) as TrackerFilter['urgency'] })}
      />
      <Select
        size="sm"
        label="Conversation with"
        options={[
          ...any('Anyone'),
          { value: 'agent', label: 'The agent' },
          ...[me, ...choices.colleagueIds.filter((id) => id !== me)].map((id) => ({ value: id, label: names.person(id) })),
        ]}
        value={filter.owner ?? ANY}
        onChange={(e) => set({ owner: orNull(e.target.value) })}
      />
    </div>
  )
}

type Ctx = { names: Names; now: Date; grouped: boolean; onOpenTicket(id: string): void }

function Board({ cases, names, now, grouped, onOpenTicket }: { cases: TrackedCase[] } & Ctx) {
  return (
    <div className="adm-tracker-board">
      {boardColumns(cases).map((col) => (
        <Card as="section" key={col.stage} aria-label={STAGE_LABEL[col.stage]} className="adm-column">
          <div className="adm-row-8" style={{ padding: '4px 6px 8px' }}>
            <Display size={20} as="h2">
              {STAGE_LABEL[col.stage]}
            </Display>
            <Text size="sm" tone="muted">
              {col.count}
            </Text>
          </div>
          {col.count === 0 && (
            <Text size="sm" tone="muted" style={{ padding: '0 6px' }}>
              None.
            </Text>
          )}
          <ul className="adm-plain adm-stack-8" aria-label={STAGE_LABEL[col.stage]}>
            {(grouped ? col.items : col.items.flatMap(ungroup)).map((item) => (
              <li key={item.kind === 'case' ? item.case.id : item.group.id}>
                {item.kind === 'case' ? (
                  <CaseCard c={item.case} names={names} now={now} onOpenTicket={onOpenTicket} />
                ) : (
                  <GroupBox group={item.group} names={names}>
                    {item.cases.map((c) => (
                      <CaseCard key={c.id} c={c} names={names} now={now} onOpenTicket={onOpenTicket} />
                    ))}
                  </GroupBox>
                )}
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  )
}

const ungroup = (item: TrackerItem): TrackerItem[] => (item.kind === 'case' ? [item] : item.cases.map((c) => ({ kind: 'case', case: c })))

function groupName(group: CaseGroup, names: Names): string {
  const b = names.building(group.buildingId)
  return b ? `${b.name} · ${b.ref}` : 'Same job'
}

/** Cases that share a job, under their building. */
function GroupBox({ group, names, children }: { group: CaseGroup; names: Names; children: ReactNode }) {
  const label = `${groupName(group, names)}: ${group.caseIds.length} cases share ${group.jobIds.join(', ')}`
  return (
    <div role="group" aria-label={label} className="adm-tracker-group">
      <Text size="xs" tone="muted" className="adm-row-8">
        <Mono size="sm">{groupName(group, names)}</Mono>· share {group.jobIds.join(', ')}
      </Text>
      {children}
    </div>
  )
}

const OWNER = (c: TrackedCase, names: Names) => (c.owner.kind === 'agent' ? 'Agent' : names.person(c.owner.personId))

function CaseCard({ c, names, now, onOpenTicket }: { c: TrackedCase; names: Names; now: Date; onOpenTicket(id: string): void }) {
  const guest = c.guestName ?? 'Unverified contact'
  return (
    <Panel as="article" className="adm-job" aria-label={`${c.id}: ${c.title}, ${guest}`}>
      <div className="adm-between">
        <UrgencyPill urgency={c.urgency} />
        <Mono size="sm" className="muted">
          {c.id}
        </Mono>
      </div>
      <Link to={`/admin/cases/${c.id}`} className="adm-tracker-title" aria-label={`Open ${c.id}: ${c.title}`}>
        {c.title}
      </Link>
      <Text size="xs" tone="muted">
        {[guest, c.unitName].filter(Boolean).join(' · ')}
      </Text>
      {c.stage === 'needs_you' && c.needsYouReason && <Pill tone="needs">{NEEDS_YOU_REASON[c.needsYouReason]}</Pill>}
      <Tickets tickets={c.tickets} names={names} onOpen={onOpenTicket} />
      <Progress c={c} />
      <div className="adm-between adm-job-foot">
        <Owner c={c} names={names} />
        <Text size="xs" tone="muted">
          open {ago(c.openedAt, now).replace(' ago', '')}
        </Text>
      </div>
    </Panel>
  )
}

function Owner({ c, names }: { c: TrackedCase; names: Names }) {
  const who = OWNER(c, names)
  return (
    <Text size="sm" className="adm-row-8">
      {c.owner.kind === 'colleague' && <Avatar name={who} size="xs" />}
      {who}
    </Text>
  )
}

/** The case's jobs as chips: team, status, due time; overdue in red. Each opens the job in full. */
function Tickets({ tickets, names, onOpen }: { tickets: Ticket[]; names: Names; onOpen(id: string): void }) {
  if (tickets.length === 0) return null
  return (
    <ul className="adm-plain adm-row-8 adm-wrap adm-tickets" aria-label="Jobs">
      {tickets.map((t) => {
        const look = jobStatusLook(t.status, { overdue: t.overdue })
        return (
          <li key={t.id}>
            <TagButton
              className="adm-ticket"
              data-overdue={t.overdue || undefined}
              data-closed={t.status === 'cancelled' || undefined}
              title={`${t.id}: ${t.title}`}
              aria-haspopup="dialog"
              onClick={() => onOpen(t.id)}
            >
              <span className="ui-vh">Open ticket {t.id}: </span>
              {names.team(t.teamId)} · {look.label}
              {t.status !== 'done' && t.status !== 'cancelled' && ` · ${clockTime(t.dueAt)}`}
              {t.shared && ' · shared'}
            </TagButton>
          </li>
        )
      })}
    </ul>
  )
}

/** The steps the guest sees on their request, so the operator knows what the guest was told. */
function Progress({ c }: { c: TrackedCase }) {
  const now = c.progress.find((s) => s.state === 'now')
  return (
    <div className="adm-stack-4">
      <ol className="adm-plain adm-progress" aria-label="What the guest sees">
        {c.progress.map((s) => (
          <li key={s.step} data-state={s.state} title={PROGRESS_LABEL[s.step]}>
            <span className="ui-vh">
              {PROGRESS_LABEL[s.step]}: {s.state === 'now' ? 'current step' : s.state === 'skipped' ? 'not needed' : s.state === 'done' ? 'done' : 'not yet'}
            </span>
          </li>
        ))}
      </ol>
      <Text size="xs" tone="muted" aria-hidden="true">
        Guest sees: {now ? PROGRESS_LABEL[now.step] : c.stage === 'resolved' || c.stage === 'resolved_today' ? 'Resolved' : PROGRESS_LABEL.guest_confirmed}
      </Text>
    </div>
  )
}

function List({ cases, names, now, grouped, onOpenTicket }: { cases: TrackedCase[] } & Ctx) {
  if (cases.length === 0) return <Text tone="sec">No cases match.</Text>
  const items = grouped ? withGroups(cases) : cases.map((c): TrackerItem => ({ kind: 'case', case: c }))
  return (
    <Panel className="adm-table">
      <div className="adm-tracker-row adm-tracker-headrow" aria-hidden="true">
        {['Case', 'Stage', 'Jobs', 'With', 'Opened', 'Last change'].map((h) => (
          <Text key={h} size="xs" tone="muted">
            {h}
          </Text>
        ))}
      </div>
      <ul className="adm-plain" aria-label="Cases">
        {items.map((item) =>
          item.kind === 'case' ? (
            <li key={item.case.id}>
              <ListRow c={item.case} names={names} now={now} onOpenTicket={onOpenTicket} />
            </li>
          ) : (
            <li key={item.group.id}>
              <div role="group" aria-label={`${groupName(item.group, names)}: ${item.cases.length} cases share ${item.group.jobIds.join(', ')}`}>
                <Text size="xs" tone="muted" className="adm-tracker-grouphead">
                  {groupName(item.group, names)} · share {item.group.jobIds.join(', ')}
                </Text>
                <ul className="adm-plain">
                  {item.cases.map((c) => (
                    <li key={c.id}>
                      <ListRow c={c} names={names} now={now} onOpenTicket={onOpenTicket} />
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          ),
        )}
      </ul>
    </Panel>
  )
}

const STAGE_TONE: Record<Stage, 'needs' | 'agent' | 'progress' | 'wait' | 'done'> = {
  needs_you: 'needs',
  agent: 'agent',
  team: 'progress',
  guest: 'wait',
  resolved_today: 'done',
  resolved: 'done',
}

// The whole row opens the case (the title link stretches over it); the ticket chips sit above it and open the ticket.
function ListRow({ c, names, now, onOpenTicket }: { c: TrackedCase; names: Names; now: Date; onOpenTicket(id: string): void }) {
  return (
    <div className="row adm-tracker-row adm-tracker-linkrow">
      <span className="adm-stack-2">
        <Link to={`/admin/cases/${c.id}`} className="adm-tracker-rowlink" aria-label={`Open ${c.id}: ${c.title}, ${c.guestName ?? 'unverified contact'}`}>
          {c.title}
        </Link>
        <Text size="xs" tone="muted">
          {[c.id, c.guestName ?? 'Unverified contact', c.unitName, c.urgency].filter(Boolean).join(' · ')}
        </Text>
      </span>
      <span>
        <Pill tone={STAGE_TONE[c.stage]}>{STAGE_LABEL[c.stage]}</Pill>
      </span>
      <Tickets tickets={c.tickets} names={names} onOpen={onOpenTicket} />
      <Owner c={c} names={names} />
      <Text size="sm" tone="muted">
        {ago(c.openedAt, now)}
      </Text>
      <Text size="sm" tone="muted">
        {ago(c.lastChangeAt, now)}
      </Text>
    </div>
  )
}
