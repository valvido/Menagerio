// Urgent (/admin/urgent): what needs a person now, one thing at a time. The
// list on the left, the open item on the right with what happened and the
// button that handles it. In the sidebar only while something is urgent; the
// Overview's cards open their item here (?item=).
import { useSearchParams } from 'react-router'
import { teamLabel } from '../../../domain/teams'
import { ButtonLink, Display, Icon, Pill, Row, Text, UrgencyPill } from '../../ui'
import { useAdmin, type AdminData } from './data'
import { caseDueAt, casesForDesk } from './logic/cases'
import { hasConversation } from './logic/conversations'
import { doubleBookingLine, nightsRange, shortDay } from './logic/doubleBookings'
import { urgentItems, type UrgentItem } from './logic/inbox'
import { NEEDS_YOU_REASON } from './logic/labels'
import { ago, dueLabel } from './logic/time'

export function UrgentScreen() {
  const data = useAdmin()
  const mine = casesForDesk(data.me.desk, data.me.teamId, data)
  const items = urgentItems({ cases: mine, jobs: data.jobs, caseJobs: data.caseJobs, doubleBookings: data.doubleBookings, desk: data.me.desk, teamId: data.me.teamId, now: data.now })
  const [params] = useSearchParams()
  // The item asked for, else the most pressing one: the page is never an empty choice.
  const current = items.find((i) => i.key === params.get('item')) ?? items[0]

  return (
    <div className="adm-case-screen">
      <section aria-label="Urgent" className="adm-queue">
        <div className="adm-between">
          <Display size={24} as="h1">
            Urgent
          </Display>
          <Text size="sm" tone="muted">
            {items.length === 0 ? 'Nothing' : `${items.length} to handle`}
          </Text>
        </div>
        <UrgentList items={items} current={current?.key} data={data} />
      </section>
      {current ? (
        <UrgentDetail item={current} data={data} />
      ) : (
        <div className="adm-case-empty-stage">
          <Text tone="sec">{data.loading ? 'Loading…' : 'Nothing urgent. The agent and the teams have everything in hand.'}</Text>
        </div>
      )}
    </div>
  )
}

/** What an item is about, in one line each: what kind, how late, where, what. */
function urgentLine(item: UrgentItem, data: AdminData) {
  if (item.kind === 'case') {
    const c = item.case
    const stay = c.reservation_resource_id ? data.stays.get(c.reservation_resource_id) : undefined
    return {
      flag: c.urgency === 'urgent' ? 'Guest blocked' : 'Past due',
      title: c.title,
      meta: [c.id, stay?.guestName, stay?.unitName].filter(Boolean).join(' · '),
      when: c.urgency === 'urgent' ? `waiting ${ago(c.created_at, data.now).replace(/ ago$/, '')}` : dueLabel(caseDueAt(c), data.now),
    }
  }
  if (item.kind === 'job') {
    const team = teamLabel(data.people.get(item.job.handed_to_id)?.name ?? item.job.handed_to_id)
    return { flag: 'Ticket overdue', title: item.job.title, meta: `${item.job.id} · ${team}`, when: dueLabel(new Date(item.job.due_at), data.now).replace(/overdue$/, 'late') }
  }
  const a = item.alert
  return { flag: 'Double booking', title: `${a.unitName} booked twice, ${nightsRange(a.nightsFrom, a.nightsTo)}`, meta: `${a.movesGuestName} moves`, when: `before ${shortDay(a.guideDay)}` }
}

const MARK: Record<UrgentItem['kind'], 'needs' | 'jobs' | 'cases'> = { case: 'needs', job: 'jobs', double: 'cases' }

function UrgentList({ items, current, data }: { items: UrgentItem[]; current: string | undefined; data: AdminData }) {
  if (items.length === 0) {
    return (
      <div className="adm-queue-empty">
        <span className="adm-queue-empty-mark" aria-hidden="true">
          ✓
        </span>
        <Text size="sm" style={{ fontWeight: 600 }}>
          Nothing urgent
        </Text>
        <Text size="xs" tone="muted">
          No guest is blocked, no ticket is late, no flat is booked twice.
        </Text>
      </div>
    )
  }
  return (
    <nav aria-label="Urgent items" className="adm-stack-4">
      {items.map((i) => {
        const line = urgentLine(i, data)
        return (
          <Row key={i.key} to={`/admin/urgent?item=${encodeURIComponent(i.key)}`} className="adm-queue-row" aria-current={i.key === current ? 'page' : undefined}>
            <span className="adm-urgent-mark" aria-hidden="true">
              <Icon name={MARK[i.kind]} size={14} />
            </span>
            <span className="adm-stack-2" style={{ flex: 1, minWidth: 0 }}>
              <span className="adm-between">
                <Text size="sm" style={{ fontWeight: 600 }}>
                  {line.flag}
                </Text>
                <Text size="xs" tone="muted">
                  {line.when}
                </Text>
              </span>
              <Text size="xs" tone="muted" className="adm-ellipsis">
                {line.meta}
              </Text>
              <Text size="sm" className="adm-ellipsis">
                {line.title}
              </Text>
            </span>
          </Row>
        )
      })}
    </nav>
  )
}

/** One urgent item: what happened, and the button that handles it. */
function UrgentDetail({ item, data }: { item: UrgentItem; data: AdminData }) {
  const line = urgentLine(item, data)
  // The guest who moves (booked last), to keep them informed.
  const mover = item.kind === 'double' ? item.alert.bookings.find((b) => b.guestName === item.alert.movesGuestName) : undefined
  // A guest who has not written yet has no conversation to open: nobody tells them before a flat is held.
  const moverWrote = mover !== undefined && hasConversation(data.messages, mover.reservationId)
  return (
    <div className="adm-case-empty-stage">
      <section aria-label={`${line.flag}: ${line.title}`} className="adm-side-card adm-stack-12 adm-urgent-detail">
        <span className="adm-between">
          <Pill tone="urgent">{line.flag}</Pill>
          <Text size="sm" style={{ fontWeight: 600 }}>
            {line.when}
          </Text>
        </span>
        <Display size={24} as="h2">
          {line.title}
        </Display>
        {item.kind === 'case' && (
          <>
            <span className="adm-row-8 adm-wrap">
              <UrgencyPill urgency={item.case.urgency} />
              {item.case.needs_you_reason && <Pill tone="needs">{NEEDS_YOU_REASON[item.case.needs_you_reason]}</Pill>}
            </span>
            {item.case.handover_note && <Text tone="sec">{item.case.handover_note}</Text>}
            <Text size="sm" tone="muted">
              {line.meta}
            </Text>
            <div className="adm-row-8 adm-wrap">
              <ButtonLink to={`/admin/cases/${item.case.id}`} variant="primary" size="sm">
                Open the case
              </ButtonLink>
            </div>
          </>
        )}
        {item.kind === 'job' && (
          <>
            {item.job.details && <Text tone="sec">{item.job.details}</Text>}
            <Text size="sm" tone="muted">
              {line.meta}
            </Text>
            <div className="adm-row-8 adm-wrap">
              {item.caseId && (
                <ButtonLink to={`/admin/cases/${item.caseId}`} variant="primary" size="sm">
                  Open the case
                </ButtonLink>
              )}
              <ButtonLink to={`/admin/work/${encodeURIComponent(item.job.handed_to_id)}`} size="sm">
                Open on the team board
              </ButtonLink>
            </div>
          </>
        )}
        {item.kind === 'double' && (
          <>
            <Text tone="sec">{doubleBookingLine(item.alert)}</Text>
            <ul className="adm-plain adm-stack-4" aria-label="Both bookings">
              {item.alert.bookings.map((b) => (
                <li key={b.reservationId}>
                  <Text size="sm">
                    {b.guestName} · {b.channelLabel} · {shortDay(b.arrival)} to {shortDay(b.departure)}
                  </Text>
                </li>
              ))}
            </ul>
            <Text size="sm" tone="sec">
              Central Ops holds a replacement flat for {item.alert.movesGuestName}. You keep {item.alert.movesGuestName.split(/\s+/)[0]} informed.
            </Text>
            <div className="adm-row-8 adm-wrap">
              {mover && !moverWrote && (
                <Text size="sm" tone="muted">
                  {mover.guestName} has not written yet. Once a flat is held, the agent tells {mover.guestName.split(/\s+/)[0]} in the chat.
                </Text>
              )}
              {mover && moverWrote && (
                <ButtonLink to={`/admin/conversations/${encodeURIComponent(mover.reservationId)}`} variant="primary" size="sm">
                  Open {mover.guestName}’s conversation
                </ButtonLink>
              )}
              {/* Moves are Guest Experience's: they send the refunds guests said yes to. */}
              {data.me.desk === 'guest_experience' && (
                <ButtonLink to="/admin/moves" size="sm">
                  Open moves
                </ButtonLink>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  )
}
