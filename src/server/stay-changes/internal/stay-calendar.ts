// What changing a stay needs to know, read from Arbio's records: the stay's
// dates and price, the next guest in the unit, and the departure cleaning. And
// the writes a booked change makes, all of them together: the reservation, the
// door codes and the cleaning plan.
import { atBerlin } from '../../../domain/time/index.ts'
import type { Tx } from '../../postgres/index.ts'
import type { StayForChanges } from './rules.ts'

type Json = unknown
const obj = (v: Json): Record<string, Json> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, Json>) : {})
const arr = (v: Json): Json[] => (Array.isArray(v) ? v : [])
const str = (v: Json): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const num = (v: Json): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const path = (v: Json, ...keys: string[]): Json => keys.reduce<Json>((at, key) => obj(at)[key], v)
const wallTime = (v: Json, fallback: string) => {
  const t = str(v)
  return t && /^([01]?\d|2[0-3]):[0-5]\d$/.test(t) ? t.padStart(5, '0') : fallback
}

const NOT_CURRENT = ['cancelled', 'expired', 'no_show']
/** The name of the extra on the booking: how a booked late check-out is found again. */
export const LATE_CHECK_OUT_EXTRA = 'Late check-out'

export type DepartureClean = { jobId: string; time: string; assignees: string[] }

export type StayCalendar = StayForChanges & {
  unitId: string
  unitName: string
  guestName: string
  guestEmail: string | null
  city: 'Berlin' | 'Vienna'
  currency: string
  /** The late check-out this stay already has, as the time it runs until. */
  lateCheckOutUntil: string | null
  /** The next guest in the unit, on or after this stay's departure day. */
  nextArrival: { date: string; checkInTime: string } | null
  /** The cleaning planned for the departure day, not yet started. */
  departureClean: DepartureClean | null
}

/**
 * Serialises changes to one unit's calendar until the transaction ends: what
 * is read here is still true when the change is written.
 */
export async function lockUnitCalendar(tx: Tx, reservationId: string) {
  await tx`
    select pg_advisory_xact_lock(hashtext('unit-calendar:' || unit_resource_id)) from reservations where resource_id = ${reservationId}`
}

/** The stay and its unit's calendar, or null for an unknown reservation. */
export async function loadStayCalendar(tx: Tx, reservationId: string): Promise<StayCalendar | null> {
  const [r] = await tx<
    { arrival: string; departure: string; lifecycle: string; doc: Json; unit_id: string; unit_name: string; unit_doc: Json; parent: string | null; guest: string }[]
  >`
    select r.arrival_date::text as arrival, r.departure_date::text as departure, r.lifecycle_state as lifecycle, r.doc,
           u.resource_id as unit_id, u.name as unit_name, u.doc as unit_doc, u.parent_pms_id as parent, r.guest_full_name as guest
    from reservations r join units u on u.resource_id = r.unit_resource_id where r.resource_id = ${reservationId}`
  if (!r) return null

  const [next] = await tx<{ date: string; doc: Json }[]>`
    select arrival_date::text as date, doc from reservations
    where unit_resource_id = ${r.unit_id} and resource_id <> ${reservationId}
      and lifecycle_state <> all(${NOT_CURRENT}) and arrival_date >= ${r.departure}::date
    order by arrival_date limit 1`
  const [clean] = await tx<{ job_id: string; doc: Json }[]>`
    select job_id::text, doc from cleaning_and_repairs
    where reservation_resource_id = ${reservationId} and department = 'housekeeping' and status = 'not_started'
      and scheduled_date = ${r.departure}::date
    order by job_id limit 1`
  const [city] = await tx<{ code: string | null }[]>`
    select id_reference as code from properties where pms_id = split_part(${r.parent ?? ''}, '.', 1)`

  const checkOutTime = wallTime(path(r.doc, 'checkOutTime'), '11:00')
  const late = arr(path(r.doc, 'pricing', 'extras')).find((e) => str(path(e, 'name')) === LATE_CHECK_OUT_EXTRA)
  return {
    reservationId,
    current: !NOT_CURRENT.includes(r.lifecycle),
    arrivalDate: r.arrival,
    departureDate: r.departure,
    checkOutTime,
    checkOutAt: atBerlin(r.departure, checkOutTime),
    nightlyRate: num(path(r.doc, 'pricing', 'nightlyRate')),
    maxNights: num(path(r.unit_doc, 'maxNights')),
    unitId: r.unit_id,
    unitName: r.unit_name,
    guestName: r.guest,
    guestEmail: str(path(r.doc, 'guest', 'email')),
    city: city?.code === 'VIE' ? 'Vienna' : 'Berlin',
    currency: str(path(r.doc, 'pricing', 'currency')) ?? 'EUR',
    lateCheckOutUntil: late ? checkOutTime : null,
    nextArrival: next ? { date: next.date, checkInTime: wallTime(path(next.doc, 'checkInTime'), '15:00') } : null,
    departureClean: clean
      ? { jobId: clean.job_id, time: wallTime(path(clean.doc, 'scheduledTime'), checkOutTime), assignees: arr(path(clean.doc, 'assignees')).map(str).filter((a): a is string => a !== null) }
      : null,
  }
}

const iso = (at: Date) => at.toISOString()

/**
 * Writes a booked change to the stay: the reservation's departure (date and
 * time) with the extra the guest pays for, the door codes, which now work
 * until the new check-out, and the departure cleaning, which moves with it.
 * One transaction: the cleaning never stays behind (HOW_WE_WORK, "what often
 * goes wrong" in processes 1 and 3).
 */
export async function writeStayChange(
  tx: Tx,
  stay: StayCalendar,
  change: {
    departureDate: string
    checkOutTime: string
    /** When the departure cleaning starts on the new departure day, if one is planned. */
    cleanTime: string | null
    extra: Record<string, unknown>
  },
): Promise<void> {
  const checkOutAt = atBerlin(change.departureDate, change.checkOutTime)
  await tx`
    update reservations set
      departure_date = ${change.departureDate}::date,
      doc = jsonb_set(
        doc || ${tx.json({ departureDate: change.departureDate, checkOutTime: change.checkOutTime } as never)}::jsonb,
        '{pricing,extras}',
        coalesce(doc #> '{pricing,extras}', '[]'::jsonb) || ${tx.json([change.extra] as never)}::jsonb,
        true)
    where resource_id = ${stay.reservationId}`
  await tx`
    update access_codes set valid_until = ${checkOutAt}, doc = doc || ${tx.json({ validUntil: iso(checkOutAt) } as never)}::jsonb
    where reservation_resource_id = ${stay.reservationId}`
  if (stay.departureClean && change.cleanTime) {
    await tx`
      update cleaning_and_repairs set
        scheduled_date = ${change.departureDate}::date,
        doc = doc || ${tx.json({ scheduledDate: change.departureDate, scheduledTime: change.cleanTime } as never)}::jsonb
      where job_id = ${stay.departureClean.jobId}::bigint`
  }
}
