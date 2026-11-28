// The Central Ops calendar (design/screens/COps-Calendar, plan package 19):
// every flat as a row, the days as columns, each booking as a bar with the
// guest's name. Pure: the web app lays the calendar out with these rules and
// the server checks a relocation with the same ones. Words follow GLOSSARY.md
// and data/HOW_WE_WORK.md §10 (a guest has to move, also for double bookings):
//
// - Every day the calendar is checked for double bookings for today and the
//   rest of the week. Only cases where both guests have paid count.
// - A replacement is held before anybody is told (§10 step 4).
// - The guest gets one option, an honest apology, any downgrade said plainly,
//   and the question whether they are happy to move (src/domain/moves).
import { downgradeOf, rankFlats, type FreeFlat, type MoveStay, type Nights } from '../moves/index.ts'

/** A flat, as the calendar shows it. */
export type CalendarFlat = {
  unitId: string
  name: string
  city: string
  buildingId: string | null
  propertyId: string | null
  bedrooms: number
  maxOccupancy: number
}

/** A booking on a flat. Dates are YYYY-MM-DD; the guest sleeps the nights from arrival to the night before departure. */
export type CalendarBooking = {
  reservationId: string
  unitId: string
  guestName: string
  channel: string
  arrival: string
  departure: string
  lifecycleState: string
  paymentState: string
  /** When the booking came in (ISO). */
  createdAt: string | null
  guests: number
  nightlyRate: number
  totalPaid: number
}

/** A move job (src/domain/moves): another place for a guest, asked for by the agent or a colleague. */
export type CalendarMove = {
  jobId: string
  reservationId: string
  status: 'to_do' | 'in_progress' | 'waiting' | 'done' | 'cancelled'
  waitingFor: string | null
  title: string
  details: string | null
  createdAt: string
}

/** A flat held for a guest by an offer they have to answer, or accepted and not moved yet. */
export type CalendarHold = {
  offerId: string
  unitId: string
  /** The guest's booking the flat is held for, when known. */
  reservationId: string | null
  from: string
  to: string
  status: 'open' | 'accepted'
}

/** A guest asked to stay longer, and the agent could not book it. */
export type ExtensionAsk = {
  caseId: string
  reservationId: string
  /** The new departure the guest asked for, when they named one. */
  until: string | null
  /** Why it was not booked, in the agent's words. */
  summary: string
  at: string
}

/** Bookings that do not hold a flat any more (GLOSSARY: current reservation). */
export const NOT_CURRENT = ['cancelled', 'expired', 'no_show'] as const
/** "Both guests paid" (§10 step 1): paid in full, or paid and partly refunded since. */
export const PAID = ['paid', 'partially_refunded'] as const

export const isCurrent = (b: Pick<CalendarBooking, 'lifecycleState'>) => !(NOT_CURRENT as readonly string[]).includes(b.lifecycleState)
export const isPaid = (b: Pick<CalendarBooking, 'paymentState'>) => (PAID as readonly string[]).includes(b.paymentState)

const day = (date: string) => new Date(`${date}T12:00:00Z`)
export function addDays(date: string, days: number): string {
  const d = day(date)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
const daysBetween = (from: string, to: string) => Math.round((day(to).getTime() - day(from).getTime()) / 86_400_000)
const later = (a: string, b: string) => (a > b ? a : b)
const earlier = (a: string, b: string) => (a < b ? a : b)

/** Do the nights [aFrom, aTo) and [bFrom, bTo) share at least one night? */
export const overlaps = (a: Nights, b: Nights) => a.from < b.to && b.from < a.to
const nightsOf = (b: CalendarBooking): Nights => ({ from: b.arrival, to: b.departure })

/** The calendar's columns: `count` days from `from`, labelled like "Sat 28". */
export function calendarDays(from: string, count: number, today: string): { date: string; label: string; today: boolean }[] {
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: '2-digit' })
  return Array.from({ length: count }, (_, i) => {
    const date = addDays(from, i)
    const parts = fmt.formatToParts(day(date))
    const label = `${parts.find((p) => p.type === 'weekday')?.value} ${parts.find((p) => p.type === 'day')?.value}`
    return { date, label, today: date === today }
  })
}

/** Two current bookings on one flat for at least one same night. */
export type Clash = {
  unitId: string
  /** The two bookings, the one made first first. */
  bookings: [CalendarBooking, CalendarBooking]
  /** The nights both hold. */
  nights: Nights
  /** Both guests paid: a double booking Central Ops must solve (§10 step 1). */
  bothPaid: boolean
  /** Who moves: the booking that came in last, unless that guest is already in the flat. */
  moves: CalendarBooking
  stays: CalendarBooking
}

const madeFirst = (a: CalendarBooking, b: CalendarBooking) =>
  (a.createdAt ?? '') < (b.createdAt ?? '') || ((a.createdAt ?? '') === (b.createdAt ?? '') && a.reservationId < b.reservationId)

/**
 * Which guest moves in a double booking: the guest already in the flat stays;
 * otherwise the booking that came in last moves, because it made the flat
 * double booked. Our rule: §10 does not say who moves.
 */
export function whoMoves(a: CalendarBooking, b: CalendarBooking, today: string): { moves: CalendarBooking; stays: CalendarBooking } {
  const aIn = a.arrival <= today
  const bIn = b.arrival <= today
  if (aIn !== bIn) return aIn ? { moves: b, stays: a } : { moves: a, stays: b }
  return madeFirst(a, b) ? { moves: b, stays: a } : { moves: a, stays: b }
}

/**
 * Every clash still to come: two current bookings on the same flat sharing a
 * night that is not over yet. Sorted by the first shared night.
 */
export function findClashes(bookings: readonly CalendarBooking[], today: string): Clash[] {
  const byUnit = new Map<string, CalendarBooking[]>()
  for (const b of bookings) {
    if (!isCurrent(b) || b.departure <= today || b.departure <= b.arrival) continue
    byUnit.set(b.unitId, [...(byUnit.get(b.unitId) ?? []), b])
  }
  const clashes: Clash[] = []
  for (const [unitId, list] of byUnit) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const [a, b] = madeFirst(list[i], list[j]) ? [list[i], list[j]] : [list[j], list[i]]
        if (!overlaps(nightsOf(a), nightsOf(b))) continue
        const nights = { from: later(a.arrival, b.arrival), to: earlier(a.departure, b.departure) }
        if (nights.to <= today) continue
        clashes.push({ unitId, bookings: [a, b], nights, bothPaid: isPaid(a) && isPaid(b), ...whoMoves(a, b, today) })
      }
    }
  }
  return clashes.sort((x, y) => x.nights.from.localeCompare(y.nights.from) || x.unitId.localeCompare(y.unitId))
}

/** Double bookings Central Ops must solve: both guests paid. "This week": the shared nights start within 7 days of today. */
export function doubleBookings(clashes: readonly Clash[], today: string, withinDays = 7): Clash[] {
  const end = addDays(today, withinDays)
  return clashes.filter((c) => c.bothPaid && c.nights.from < end)
}

/** Move jobs still open: a colleague or the agent asked for another place and it is not done. */
export const openMoves = (moves: readonly CalendarMove[]) => moves.filter((m) => m.status !== 'done' && m.status !== 'cancelled')

/** A bar's look on the calendar (the legend: booked, clash, asked but not booked, move requested, new today). */
export type BarMark = 'booked' | 'clash' | 'asked' | 'move' | 'new'

export type Bar = {
  id: string
  reservationId: string | null
  label: string
  /** Where the bar starts and ends, in half days from the window's first morning: a stay runs from midday on arrival to midday on departure. */
  start: number
  end: number
  /** 0: the first line of the row; 1: a second line, for a bar that overlaps another. */
  lane: 0 | 1
  mark: BarMark
  /** Spoken and shown on hover: the guest, the channel, the dates and the mark. */
  title: string
}

export type CalendarRow = { flat: CalendarFlat; bars: Bar[] }

const DATE = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })
const shortDate = (date: string) => DATE.format(day(date))
const CHANNELS: Record<string, string> = { airbnbOfficial: 'Airbnb', airbnb: 'Airbnb', bookingcom: 'Booking.com', expedia: 'Expedia', direct: 'Direct', vrbo: 'Vrbo' }
export const channelName = (channel: string) => CHANNELS[channel] ?? channel
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name

const MARK_WORDS: Record<BarMark, string> = { booked: 'booked', clash: 'clash', asked: 'asked, not booked', move: 'move requested', new: 'new today' }

/** The bar's half-day span inside the window, or null when it lies outside. */
function span(from: string, to: string, window: { from: string; days: number }) {
  const start = Math.max(0, daysBetween(window.from, from) * 2 + 1)
  const end = Math.min(window.days * 2, daysBetween(window.from, to) * 2 + 1)
  return end > start ? { start, end } : null
}

/**
 * The calendar's rows: one per flat (filtered to a city when given), with a
 * bar for each current booking, each flat held for a guest, and each extension
 * asked for and not booked. A booking that clashes is marked as a clash
 * (danger), one with an open move job as move requested, one that came in
 * today as new today. Bars that overlap go on two lines.
 */
export function buildCalendar(input: {
  flats: readonly CalendarFlat[]
  bookings: readonly CalendarBooking[]
  moves: readonly CalendarMove[]
  holds: readonly CalendarHold[]
  asks: readonly ExtensionAsk[]
  window: { from: string; days: number }
  today: string
  city?: string | null
}): CalendarRow[] {
  const { window, today } = input
  const clashing = new Set(findClashes(input.bookings, today).flatMap((c) => c.bookings.map((b) => b.reservationId)))
  const moving = new Set(openMoves(input.moves).map((m) => m.reservationId))
  const byId = new Map(input.bookings.map((b) => [b.reservationId, b]))
  const flats = input.flats.filter((f) => !input.city || f.city === input.city)

  return flats.map((flat) => {
    const bars: Omit<Bar, 'lane'>[] = []
    for (const b of input.bookings) {
      if (b.unitId !== flat.unitId || !isCurrent(b)) continue
      const s = span(b.arrival, b.departure, window)
      if (!s) continue
      const mark: BarMark = clashing.has(b.reservationId)
        ? 'clash'
        : moving.has(b.reservationId)
          ? 'move'
          : b.createdAt && isNewToday(b.createdAt, today)
            ? 'new'
            : 'booked'
      const label = mark === 'new' ? `${b.guestName} · new today` : b.guestName
      bars.push({ id: `rsv-bar-${b.reservationId}`, reservationId: b.reservationId, label, ...s, mark, title: `${b.guestName}, ${channelName(b.channel)}, ${shortDate(b.arrival)} to ${shortDate(b.departure)}: ${MARK_WORDS[mark]}` })
    }
    for (const h of input.holds) {
      // Once the booking itself moved there, the booking's bar shows it.
      if (h.unitId !== flat.unitId || (h.reservationId && byId.get(h.reservationId)?.unitId === h.unitId)) continue
      const s = span(h.from, h.to, window)
      if (!s) continue
      const guest = h.reservationId ? byId.get(h.reservationId)?.guestName : undefined
      const who = guest ? firstName(guest) : 'A guest'
      const what = h.status === 'open' ? 'held, waiting for the guest' : 'said yes, not moved yet'
      bars.push({ id: `hold-bar-${h.offerId}`, reservationId: h.reservationId, label: `${who} · held`, ...s, mark: 'asked', title: `${guest ?? 'A guest'}, ${shortDate(h.from)} to ${shortDate(h.to)}: ${what}` })
    }
    for (const a of input.asks) {
      const b = byId.get(a.reservationId)
      if (!b || b.unitId !== flat.unitId || !a.until || a.until <= b.departure) continue
      const s = span(b.departure, a.until, window)
      if (!s) continue
      bars.push({ id: `ask-bar-${a.caseId}`, reservationId: b.reservationId, label: `${firstName(b.guestName)} · extension?`, ...s, mark: 'asked', title: `${b.guestName} asks to stay until ${shortDate(a.until)}: asked, not booked` })
    }
    return { flat, bars: inLanes(bars) }
  })
}

/** "New today": the booking came in on today's Berlin date. */
function isNewToday(createdAt: string, today: string): boolean {
  const berlin = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(createdAt))
  return berlin === today
}

/** Bars sorted by start; one that overlaps a bar on the first line goes on the second. */
function inLanes(bars: Omit<Bar, 'lane'>[]): Bar[] {
  const sorted = [...bars].sort((a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id))
  let firstLaneEnd = -1
  return sorted.map((bar) => {
    if (bar.start >= firstLaneEnd) {
      firstLaneEnd = bar.end
      return { ...bar, lane: 0 as const }
    }
    return { ...bar, lane: 1 as const }
  })
}

/** What waits for Central Ops, most pressing first. */
export type NeedsYouItem =
  | { kind: 'double_booking'; key: string; clash: Clash; flat: CalendarFlat | undefined; move: CalendarMove | undefined }
  | { kind: 'move'; key: string; move: CalendarMove; booking: CalendarBooking | undefined; flat: CalendarFlat | undefined }
  | { kind: 'extension'; key: string; ask: ExtensionAsk; booking: CalendarBooking | undefined; flat: CalendarFlat | undefined }

/**
 * Needs you: the double bookings of this week (both guests paid; hold a
 * replacement before telling anyone), the relocations other teams asked for
 * that wait for Central Ops' choice, and the extensions guests asked for that
 * the agent could not book. A double booking whose move is already under way
 * shows that move; a move job for a double booking is not listed twice.
 */
export function needsYou(input: {
  flats: readonly CalendarFlat[]
  bookings: readonly CalendarBooking[]
  moves: readonly CalendarMove[]
  asks: readonly ExtensionAsk[]
  today: string
}): NeedsYouItem[] {
  const flatOf = (unitId: string | undefined) => input.flats.find((f) => f.unitId === unitId)
  const byId = new Map(input.bookings.map((b) => [b.reservationId, b]))
  const open = openMoves(input.moves)
  const doubles = doubleBookings(findClashes(input.bookings, input.today), input.today)
  const inDouble = new Set(doubles.flatMap((c) => c.bookings.map((b) => b.reservationId)))

  const items: NeedsYouItem[] = doubles.map((clash) => ({
    kind: 'double_booking',
    key: `double-${clash.bookings[0].reservationId}-${clash.bookings[1].reservationId}`,
    clash,
    flat: flatOf(clash.unitId),
    move: open.find((m) => inDouble.has(m.reservationId) && clash.bookings.some((b) => b.reservationId === m.reservationId)),
  }))
  for (const move of [...open].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (inDouble.has(move.reservationId)) continue
    // Only what waits for Central Ops' choice; an offer the guest is answering waits for the guest.
    if (!(move.status === 'waiting' && move.waitingFor === 'decision')) continue
    const booking = byId.get(move.reservationId)
    items.push({ kind: 'move', key: `move-${move.jobId}`, move, booking, flat: flatOf(booking?.unitId) })
  }
  for (const ask of [...input.asks].sort((a, b) => a.at.localeCompare(b.at))) {
    const booking = byId.get(ask.reservationId)
    if (booking && booking.departure <= input.today) continue
    items.push({ kind: 'extension', key: `ask-${ask.caseId}`, ask, booking, flat: flatOf(booking?.unitId) })
  }
  return items
}

/** The nights a guest who must move needs another flat for: from today, or their arrival, until departure. Null when the stay is over. */
export function relocationNights(booking: Pick<CalendarBooking, 'arrival' | 'departure'>, today: string): Nights | null {
  const from = later(today, booking.arrival)
  return booking.departure > from ? { from, to: booking.departure } : null
}

/** The stay as the move rules see it (src/domain/moves). */
export function moveStayOf(booking: CalendarBooking, flat: CalendarFlat): MoveStay {
  return {
    unitId: flat.unitId,
    unitName: flat.name,
    buildingId: flat.buildingId,
    propertyId: flat.propertyId,
    guests: booking.guests,
    bedrooms: flat.bedrooms,
    nightlyRate: booking.nightlyRate,
    totalPaid: booking.totalPaid,
    departureDate: booking.departure,
  }
}

/** A flat Central Ops can hold for the guest who moves, in Arbio's order, with the downgrade said plainly. */
export type Replacement = { flat: CalendarFlat; where: 'same building' | 'same address' | 'same city'; downgrade: string | null }

/**
 * The flats free for every night the guest needs, in the same city, that fit
 * everyone, in Arbio's order (rankFlats: same building, then same address,
 * then the city; no downgrade before a downgrade). Free: no current booking and
 * no hold on any of those nights. The server checks again when the flat is held
 * (and also keeps out flats in a building with an open problem).
 */
export function replacementsFor(input: {
  booking: CalendarBooking
  flats: readonly CalendarFlat[]
  bookings: readonly CalendarBooking[]
  holds: readonly CalendarHold[]
  today: string
}): Replacement[] {
  const flat = input.flats.find((f) => f.unitId === input.booking.unitId)
  const nights = relocationNights(input.booking, input.today)
  if (!flat || !nights) return []
  const stay = moveStayOf(input.booking, flat)
  const free: FreeFlat[] = input.flats
    .filter((f) => f.city === flat.city && f.unitId !== flat.unitId)
    .filter((f) => !input.bookings.some((b) => b.unitId === f.unitId && isCurrent(b) && overlaps(nightsOf(b), nights)))
    .filter((f) => !input.holds.some((h) => h.unitId === f.unitId && overlaps(h, nights)))
    .map((f) => ({ unitId: f.unitId, unitName: f.name, buildingId: f.buildingId, propertyId: f.propertyId, maxOccupancy: f.maxOccupancy, bedrooms: f.bedrooms, buildingProblem: false }))
  const byId = new Map(input.flats.map((f) => [f.unitId, f]))
  return rankFlats(stay, free).map((f) => ({
    flat: byId.get(f.unitId)!,
    where: flat.buildingId && f.buildingId === flat.buildingId ? 'same building' : flat.propertyId && f.propertyId === flat.propertyId ? 'same address' : 'same city',
    downgrade: downgradeOf(stay, f),
  }))
}

/** Why a guest has to move, as the draft to the guest says it. */
export type RelocationReason = 'double_booking' | 'flat_unusable'

const dateForGuest = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' }).format(day(date))

/**
 * The agent's draft of the first message to the guest who moves: an honest
 * apology and what happens now (§10 step 5). The offer itself (the flat, any
 * downgrade, yes or no and by when) follows as its own line from the move rules.
 */
export function relocationDraft(input: { guestName: string; flatName: string; nights: Nights; reason: RelocationReason }): string {
  const name = firstName(input.guestName)
  const when = `${dateForGuest(input.nights.from)} to ${dateForGuest(input.nights.to)}`
  const why =
    input.reason === 'double_booking'
      ? `${input.flatName} was booked twice for your dates (${when}). That is our mistake, and we are very sorry.`
      : `${input.flatName} cannot be used for your dates (${when}), and we are very sorry.`
  return `Hello ${name}, this is Arbio. ${why} We have held another apartment for you at no extra cost. You can say yes or no to it on your request; nothing changes until you say yes.`
}

/** The draft's limits, as the event allows them. */
export const RELOCATION_MESSAGE_MAX = 1000
