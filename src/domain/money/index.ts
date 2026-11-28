// Money things FinOps closes (money_items): how each reads on the FinOps desk
// and on a case's timeline. Words follow GLOSSARY.md.
//   payment        a booking not charged yet, partly paid or pending
//   refund         money back to a guest, approved by Guest Experience
//   deposit_claim  damage after a stay, with photos and a quote
//   invoice        a booking billed to a company

export type MoneyKind = 'payment' | 'refund' | 'deposit_claim' | 'invoice'

/** The desk's tabs, in order. */
export const MONEY_TABS: readonly { kind: MoneyKind; label: string; heading: string; path: string }[] = [
  { kind: 'payment', label: 'Payments', heading: 'Not charged yet', path: '' },
  { kind: 'refund', label: 'Refunds', heading: 'Refunds to pay', path: 'refunds' },
  { kind: 'deposit_claim', label: 'Deposits', heading: 'Deposit claims', path: 'deposits' },
  { kind: 'invoice', label: 'Invoices', heading: 'Company invoices', path: 'invoices' },
]

/** What FinOps does to close one, as the button and the timeline say it. */
export const DONE_VERB: Record<MoneyKind, { button: string; past: string }> = {
  payment: { button: 'Mark charged', past: 'charged' },
  refund: { button: 'Mark paid', past: 'paid' },
  deposit_claim: { button: 'Mark claimed', past: 'claimed' },
  invoice: { button: 'Mark sent', past: 'sent' },
}

const NOUN: Record<MoneyKind, string> = { payment: 'payment', refund: 'refund', deposit_claim: 'deposit claim', invoice: 'invoice' }

/** "236 €", "40.50 €". */
export function eur(amount: number): string {
  const rounded = Math.round(amount * 100) / 100
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(2)} €`
}

/** The fields of a money_items row the lines below read. */
export type MoneyLine = {
  kind: MoneyKind
  status: 'open' | 'done'
  amount_eur: number
  reason: string
  company: string | null
  due_on: string | null
  created_at: string
}

const PAYMENT_STATE: Record<string, string> = {
  awaiting_charge: 'Awaiting charge',
  partially_paid: 'Partially paid',
  pending: 'Pending',
}

/** The State column: "Awaiting charge · 352 €", "Refund · 236 € · 2 nights, heating off". */
export function stateLine(item: MoneyLine): string {
  const amount = eur(item.amount_eur)
  switch (item.kind) {
    case 'payment':
      return item.reason === 'partially_paid'
        ? `Partially paid · ${amount} open`
        : `${PAYMENT_STATE[item.reason] ?? item.reason} · ${amount}`
    case 'refund':
      return `Refund · ${amount} · ${item.reason}`
    case 'deposit_claim':
      return `Claim · ${amount} · ${item.reason}`
    case 'invoice':
      return `Invoice · ${item.company ?? 'company'} · ${amount}`
  }
}

const ZONE = 'Europe/Berlin'
const dayMonth = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(new Date(`${date}T12:00:00Z`))
const berlinDay = (at: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at))
const daysBetween = (from: string, to: string) =>
  Math.round((new Date(`${to}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / 86_400_000)

/** "today", "tomorrow", "yesterday" or "2 Dec", for a date seen on `today` (both YYYY-MM-DD). */
function relativeDay(date: string, today: string): string {
  const days = daysBetween(today, date)
  if (days === 0) return 'today'
  if (days === 1) return 'tomorrow'
  if (days === -1) return 'yesterday'
  return dayMonth(date)
}

/**
 * The When column, seen on `today` (Berlin, YYYY-MM-DD): a payment by the
 * guest's arrival ("arrives today", "arrived 26 Nov"), an invoice by their
 * departure, a refund or claim by the day it came in ("approved today").
 */
export function whenLine(item: Pick<MoneyLine, 'kind' | 'due_on' | 'created_at'>, today: string): string {
  if (item.due_on && (item.kind === 'payment' || item.kind === 'invoice')) {
    const past = item.due_on < today
    const verb = item.kind === 'payment' ? (past ? 'arrived' : 'arrives') : past ? 'left' : 'leaves'
    return `${verb} ${relativeDay(item.due_on, today)}`
  }
  const verb = item.kind === 'refund' ? 'approved' : 'reported'
  return `${verb} ${relativeDay(berlinDay(item.created_at), today)}`
}

/** Open first; then what is due (or came in) first; done ones latest first. */
export function sortForDesk<T extends Pick<MoneyLine, 'status' | 'due_on' | 'created_at'> & { done_at?: string | null }>(items: readonly T[]): T[] {
  const key = (item: T) => item.due_on ?? item.created_at.slice(0, 10)
  return [...items].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'open' ? -1 : 1
    if (a.status === 'done') return (b.done_at ?? '').localeCompare(a.done_at ?? '')
    return key(a).localeCompare(key(b)) || a.created_at.localeCompare(b.created_at)
  })
}

/** How many are open, per kind. */
export function openCounts(items: readonly Pick<MoneyLine, 'kind' | 'status'>[]): Record<MoneyKind, number> {
  const counts: Record<MoneyKind, number> = { payment: 0, refund: 0, deposit_claim: 0, invoice: 0 }
  for (const item of items) if (item.status === 'open') counts[item.kind]++
  return counts
}

/** The internal timeline line when a money thing reaches FinOps: "Refund of 236 € handed to FinOps: 2 nights, heating off". */
export function requestedLine(kind: MoneyKind, amount: number, reason: string): string {
  const noun = NOUN[kind]
  return `${noun[0].toUpperCase()}${noun.slice(1)} of ${eur(amount)} handed to FinOps: ${reason}`
}

/** The internal timeline line when FinOps closes one: "FinOps paid the refund of 236 €". */
export function doneLine(kind: MoneyKind, amount: number): string {
  return `FinOps ${DONE_VERB[kind].past} the ${NOUN[kind]} of ${eur(amount)}`
}
