import { useState } from 'react'
import {
  compensationOptions,
  draftMessage,
  howLongLine,
  LEVEL_LABEL,
  mayDecide,
  REASON_LABEL,
  reviewDeadline,
  reviewLine,
  sortQueue,
  waitsForFix,
  type CompensationOption,
  type CompensationReason,
} from '../../../domain/compensation'
import { eur } from '../../../domain/money'
import type { AdminDesk } from '../../../domain/teams'
import { Button, Card, ChoiceCard, Display, Mono, Panel, Pill, Text, TextArea } from '../../ui'

/** One compensation request as the desk shows it: the row, with the stay it is about. */
export type DeskRequest = {
  id: string
  caseId: string
  status: 'waiting' | 'decided'
  reason: CompensationReason
  asks: string
  askedPercent: number | null
  askedEur: number | null
  problem: string
  coreFunction: boolean
  nightsAffected: number
  /** When it was fixed, or the case resolved; null while not. */
  fixedAt: string | null
  ourMiss: string | null
  createdAt: string
  decidedAt: string | null
  decidedKind: 'refund' | 'voucher' | null
  decidedAmount: number | null
  guest: string
  flat: string
  channel: string
  arrival: string
  departure: string
  paid: number
  nightlyRate: number
}

/** A refund on its way to the guest (money_items), as the Refunds tab shows it. */
export type DeskRefund = { id: string; guest: string; flat: string; amount: number; reason: string; status: 'open' | 'done'; createdAt: string }

export type GxTab = 'compensation' | 'refunds' | 'reviews'

export type GxDeskProps = {
  tab: GxTab
  desk: AdminDesk | null
  requests: readonly DeskRequest[]
  refunds: readonly DeskRefund[]
  selectedId: string | undefined
  now: Date
  /** Berlin date, YYYY-MM-DD. */
  today: string
  basePath: string
  loading: boolean
  onDecide: (requestId: string, optionId: CompensationOption['id'], message: string) => Promise<{ ok: true } | { ok: false; reason: string }>
}

const DAY_MONTH = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })
const dayMonth = (date: string) => DAY_MONTH.format(new Date(`${date}T12:00:00Z`))
const WHEN = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const stayDates = (r: Pick<DeskRequest, 'arrival' | 'departure'>) => `${dayMonth(r.arrival)}–${dayMonth(r.departure)}`

const optionsOf = (r: DeskRequest) =>
  compensationOptions(
    { reason: r.reason, problem: r.problem, coreFunction: r.coreFunction, nightsAffected: r.nightsAffected, askedPercent: r.askedPercent, askedEur: r.askedEur },
    { totalPaid: r.paid, nightlyRate: r.nightlyRate, arrival: r.arrival, departure: r.departure },
  )

const withDeadline = (r: DeskRequest) => ({ ...r, status: r.status, review_deadline: reviewDeadline(r.channel, r.departure), created_at: r.createdAt, decided_at: r.decidedAt })

/**
 * The Guest Experience desk (design/screens/GX-Desk): guests waiting for a
 * compensation decision, the facts it rests on, the options with the limits,
 * and the message the guest gets. Refunds and review windows on their tabs.
 */
export function GxDeskView(props: GxDeskProps) {
  return (
    <div className="gx-desk">
      <header className="gx-stack-4">
        <Mono size="sm" className="muted">
          Guest Experience · Mon–Fri · weekends: Guest Communication decides within its limits
        </Mono>
        <Display size={40} as="h1">
          {props.tab === 'compensation' ? 'Compensation' : props.tab === 'refunds' ? 'Refunds' : 'Reviews'}
        </Display>
      </header>
      {props.tab === 'compensation' && <CompensationTab {...props} />}
      {props.tab === 'refunds' && <RefundsTab refunds={props.refunds} loading={props.loading} />}
      {props.tab === 'reviews' && <ReviewsTab {...props} />}
    </div>
  )
}

function CompensationTab(props: GxDeskProps) {
  const waiting = sortQueue(props.requests.filter((r) => r.status === 'waiting').map(withDeadline))
  const selected = waiting.find((r) => r.id === props.selectedId) ?? waiting[0]
  if (!selected) return <Text tone="sec">{props.loading ? 'Loading…' : 'Nobody is waiting for a decision.'}</Text>
  const sameFlat = props.requests.filter((r) => r.id !== selected.id && r.flat === selected.flat && r.status === 'waiting')
  return (
    <div className="gx-split">
      <nav aria-label="Waiting for a decision" className="gx-side">
        <Mono size="sm" className="muted">
          Waiting for a decision
        </Mono>
        {waiting.map((r) => (
          <Panel key={r.id} to={`${props.basePath}/${r.id}`} className="gx-item" aria-current={r.id === selected.id ? 'true' : undefined}>
            <span className="gx-between">
              <Text style={{ fontWeight: 500 }}>{r.guest}</Text>
              <Text size="xs" tone="muted">
                {REASON_LABEL[r.reason]}
              </Text>
            </span>
            <Text size="xs" tone="sec">
              {r.flat} · {stayDates(r)}
            </Text>
            <Text size="sm">{r.asks}</Text>
          </Panel>
        ))}
      </nav>
      <Decision key={selected.id} request={selected} {...props} />
      {sameFlat.length > 0 && (
        <Card as="aside" className="gx-aside" aria-label="Same flat, now">
          <Mono size="sm" className="muted">
            Same flat, now
          </Mono>
          {sameFlat.map((r) => (
            <span key={r.id} className="gx-between">
              <Text size="sm" tone="sec">
                {r.guest}
              </Text>
              <Text size="sm">
                {r.problem} · {REASON_LABEL[r.reason].toLowerCase()}
              </Text>
            </span>
          ))}
        </Card>
      )}
    </div>
  )
}

function Decision({ request, desk, now, today, onDecide }: GxDeskProps & { request: DeskRequest }) {
  const options = optionsOf(request)
  const [optionId, setOptionId] = useState<CompensationOption['id'] | undefined>(options[0]?.id)
  const option = options.find((o) => o.id === optionId)
  const draftFor = (o: CompensationOption | undefined) =>
    o ? draftMessage({ guestName: request.guest, problem: request.problem, ourMiss: request.ourMiss, option: o, channel: request.channel }) : ''
  const [message, setMessage] = useState(() => draftFor(option))
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const fixFirst = waitsForFix(request.reason, request.fixedAt)
  const may = option ? mayDecide(desk, option.level, now) : null
  const why = fixFirst ? 'Fix first, compensate second: the problem is not fixed yet.' : may && !may.ok ? `Not yours to decide: ${may.reason}.` : null

  function choose(o: CompensationOption) {
    setOptionId(o.id)
    setMessage(draftFor(o))
    setProblem(null)
  }

  async function approve() {
    if (!option) return
    setBusy(true)
    setProblem(null)
    const result = await onDecide(request.id, option.id, message.trim())
    if (!result.ok) setProblem(result.reason)
    setBusy(false)
  }

  return (
    <section className="gx-main" aria-labelledby="gx-case">
      <div className="gx-stack-8">
        <div className="gx-row-8 gx-wrap">
          <Pill tone={request.reason === 'promise_not_kept' || request.reason === 'left_flat' ? 'urgent' : 'needs'}>{REASON_LABEL[request.reason]}</Pill>
          <Pill tone="wait">{reviewLine(request.channel, request.departure, today)}</Pill>
        </div>
        <Display size={32} as="h2" id="gx-case">
          {request.guest}: {request.asks}
        </Display>
        <Text tone="sec">
          {request.flat} · {stayDates(request)} · paid {eur(request.paid)} · case {request.caseId}
        </Text>
      </div>

      <Card className="gx-facts">
        <Fact label="How bad" value={request.problem} detail={request.coreFunction ? 'Core function' : 'Not a core function'} />
        <Fact label="How long" value={howLongLine(request.nightsAffected, request)} detail={request.fixedAt ? `Fixed ${WHEN.format(new Date(request.fixedAt))}` : 'Not fixed yet'} />
        <Fact label="Our miss" value={request.ourMiss ?? 'None'} detail={request.ourMiss ? 'On top of the problem' : 'We kept our word'} />
      </Card>

      <Card className="gx-stack-8">
        <Mono size="sm" className="muted" id="gx-options">
          Options
        </Mono>
        <div role="radiogroup" aria-labelledby="gx-options" className="gx-stack-8">
          {options.map((o) => (
            <ChoiceCard
              key={o.id}
              name={`gx-option-${request.id}`}
              checked={o.id === optionId}
              onChange={() => choose(o)}
              label={o.label}
              note={`${o.kind === 'refund' ? 'Refund, FinOps pays it' : 'Credit for a next stay'} · ${LEVEL_LABEL[o.level]}`}
            />
          ))}
        </div>
        <Text size="xs" tone="muted">
          A threat of a bad review doesn’t change the amount. FinOps pays a refund once approved.
        </Text>
      </Card>

      <TextArea label="Message to the guest" rows={5} value={message} onChange={(e) => setMessage(e.target.value)} hint="The guest gets it in the chat, and sees the decision on their request." />

      {(why || problem) && (
        <Text role="alert" size="sm" style={{ fontWeight: 600 }}>
          {problem ?? why}
        </Text>
      )}
      <div className="gx-row-8 gx-wrap">
        <Button variant="primary" disabled={busy || !option || !message.trim() || why !== null} onClick={() => void approve()}>
          {busy ? 'Sending…' : option?.kind === 'refund' ? 'Approve and send to FinOps' : 'Approve and send'}
        </Button>
      </div>
    </section>
  )
}

function Fact({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="gx-stack-4">
      <Mono size="sm" className="muted">
        {label}
      </Mono>
      <Display size={24} as="p">
        {value}
      </Display>
      <Text size="sm" tone="sec">
        {detail}
      </Text>
    </div>
  )
}

function RefundsTab({ refunds, loading }: { refunds: readonly DeskRefund[]; loading: boolean }) {
  const rows = [...refunds].sort((a, b) => (a.status === b.status ? b.createdAt.localeCompare(a.createdAt) : a.status === 'open' ? -1 : 1))
  if (!rows.length) return <Text tone="sec">{loading ? 'Loading…' : 'No refunds yet.'}</Text>
  return (
    <Panel className="gx-table-wrap">
      <table className="gx-table">
        <caption className="gx-sr">Refunds handed to FinOps</caption>
        <thead>
          <tr>
            <th scope="col">Guest</th>
            <th scope="col">Flat</th>
            <th scope="col">Refund</th>
            <th scope="col">Where it stands</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <th scope="row">{r.guest}</th>
              <td>{r.flat}</td>
              <td>
                {eur(r.amount)} · {r.reason}
              </td>
              <td>{r.status === 'done' ? <Pill tone="done">Paid by FinOps</Pill> : <Pill tone="wait">With FinOps</Pill>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  )
}

function ReviewsTab({ requests, today, loading }: GxDeskProps) {
  const open = sortQueue(requests.map(withDeadline).filter((r) => r.review_deadline !== null && r.review_deadline >= today))
  if (!open.length) return <Text tone="sec">{loading ? 'Loading…' : 'No review window open for a guest on the desk.'}</Text>
  return (
    <Panel className="gx-table-wrap">
      <table className="gx-table">
        <caption className="gx-sr">Review windows still open</caption>
        <thead>
          <tr>
            <th scope="col">Guest</th>
            <th scope="col">Flat</th>
            <th scope="col">Review window</th>
            <th scope="col">Compensation</th>
          </tr>
        </thead>
        <tbody>
          {open.map((r) => (
            <tr key={r.id}>
              <th scope="row">{r.guest}</th>
              <td>{r.flat}</td>
              <td>{reviewLine(r.channel, r.departure, today)}</td>
              <td>
                {r.status === 'decided' && r.decidedAmount !== null ? (
                  <Pill tone="done">{`${r.decidedKind === 'voucher' ? 'Voucher' : 'Refund'} of ${eur(r.decidedAmount)}`}</Pill>
                ) : (
                  <Pill tone="needs">Waiting for a decision</Pill>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  )
}
