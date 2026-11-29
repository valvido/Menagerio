import { useMemo, useState } from 'react'
import { useParams } from 'react-router'
import { Avatar, Display, Row, SegmentedToggle, Text, usePhone } from '../../ui'
import { BackTo, OpenCase } from './CaseScreen'
import { useAdmin, type AdminData } from './data'
import { conversationCounts, conversations, filterConversations, type Conversation, type ConversationFilter } from './logic/conversations'
import { NEEDS_YOU_REASON } from './logic/labels'
import { ago } from './logic/time'

const CHANNEL = { chat: 'Chat', call: 'Call', sms: 'SMS', email: 'Email' } as const

/**
 * Conversations (design/screens/Admin-Ticket, Nav-Admin "Conversations"): every
 * guest conversation on the left, the chosen one opened on its case in the
 * middle, as on the case page. Reading is always allowed; writing after Take over.
 */
export function ConversationsScreen() {
  const data = useAdmin()
  const { reservationId } = useParams()
  const all = useMemo(() => conversations(data.messages, data.cases), [data.messages, data.cases])
  const counts = conversationCounts(all, data.me.personId, data.now)
  const [filter, setFilter] = useState<ConversationFilter>('all')
  const shown = filterConversations(all, filter, data.me.personId)
  const current = all.find((c) => c.reservationId === reservationId)
  const kase = current?.caseId ? data.cases.find((c) => c.id === current.caseId) : undefined
  // On a phone: the inbox, or the open conversation with a way back to it, never both.
  const phone = usePhone()
  const showInbox = !phone || reservationId === undefined

  return (
    <div className="adm-case-screen">
      {showInbox && (
        <section aria-label="Conversations" className="adm-queue adm-inbox">
          <Display size={24} as="h2">
            Conversations
          </Display>
          <SegmentedToggle<ConversationFilter>
            label="Which conversations"
            size="sm"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'needs', label: `Needs you ${counts.needs}` },
              { value: 'all', label: `All ${counts.all}` },
              { value: 'mine', label: `Yours ${counts.mine}` },
              { value: 'agent', label: `Agent ${counts.agent}` },
            ]}
          />
          <ConversationList list={shown} current={reservationId} data={data} />
        </section>
      )}
      {phone && reservationId !== undefined && <BackTo to="/admin/conversations" label="Conversations" />}

      {reservationId === undefined ? (
        phone ? null : (
          <div className="adm-conversation adm-empty">
            <Text tone="sec">Pick a conversation.</Text>
          </div>
        )
      ) : kase ? (
        <OpenCase key={kase.id} c={kase} data={data} />
      ) : (
        <div className="adm-conversation adm-empty">
          <Text tone="sec">
            {data.loading
              ? 'Loading the conversation…'
              : current
                ? `The agent answered ${guestOf(current, data)} without opening a case. Last message: “${current.last.body}”`
                : silentGuest(reservationId, data)
                  ? `${silentGuest(reservationId, data)} has not written yet.`
                  : 'There is no such conversation.'}
          </Text>
        </div>
      )}
    </div>
  )
}

/** A known guest who has no conversation yet, e.g. the one who moves in a double booking. */
const silentGuest = (reservationId: string, data: AdminData) =>
  data.stays.get(reservationId)?.guestName ?? data.doubleBookings.flatMap((d) => d.bookings).find((b) => b.reservationId === reservationId)?.guestName

const guestOf = (c: Conversation, data: AdminData) => data.stays.get(c.reservationId)?.guestName ?? 'the guest'

function ConversationList({ list, current, data }: { list: Conversation[]; current: string | undefined; data: AdminData }) {
  if (list.length === 0) return <Text tone="sec">Nothing here.</Text>
  return (
    <ol aria-label="Conversations" className="adm-plain adm-stack-4">
      {list.map((c) => {
        const stay = data.stays.get(c.reservationId)
        const guest = stay?.guestName ?? 'Guest'
        const kase = c.caseId ? data.cases.find((k) => k.id === c.caseId) : undefined
        const details = [stay?.unitName, CHANNEL[c.channel], c.language].filter(Boolean).join(' · ')
        return (
          <li key={c.reservationId}>
            <Row
              to={`/admin/conversations/${c.reservationId}`}
              className="adm-queue-row"
              aria-current={c.reservationId === current ? 'page' : undefined}
            >
              <Avatar name={guest} size="sm" />
              <span className="adm-stack-2" style={{ flex: 1, minWidth: 0 }}>
                <span className="adm-between">
                  <Text size="sm" style={{ fontWeight: 500 }}>
                    {guest}
                  </Text>
                  <Text size="xs" tone="muted">
                    {ago(c.last.at, data.now)}
                  </Text>
                </span>
                <Text size="xs" tone="muted">
                  {details}
                </Text>
                <Text size="sm" className="adm-ellipsis">
                  {c.last.from === 'guest' ? '' : c.last.from === 'agent' ? 'Agent: ' : 'Arbio: '}
                  {c.last.body}
                </Text>
                <span className="adm-between">
                  <Text size="xs" tone={c.needsYou ? undefined : 'muted'}>
                    {c.needsYou ? (kase?.needs_you_reason ? NEEDS_YOU_REASON[kase.needs_you_reason] : 'Needs you') : ''}
                  </Text>
                  {c.owner.kind === 'agent' ? (
                    <Text size="xs" tone="muted">
                      Agent
                    </Text>
                  ) : (
                    <Avatar name={data.people.get(c.owner.personId)?.name ?? 'Colleague'} size="xs" announce />
                  )}
                </span>
              </span>
            </Row>
          </li>
        )
      })}
    </ol>
  )
}
