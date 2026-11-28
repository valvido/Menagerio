// What the Central Ops calendar reads, straight from Supabase under row-level
// security: every flat, property and booking (migration
// back_office_and_owner_roles), the move jobs and offers (moves_and_offers),
// and the extensions the agent could not book (central_ops_calendar).
import type { CalendarBooking, CalendarFlat, CalendarHold, CalendarMove, ExtensionAsk } from '../../../domain/calendar'
import { supabase } from '../../session'

export type CalendarData = {
  flats: CalendarFlat[]
  bookings: CalendarBooking[]
  moves: CalendarMove[]
  holds: CalendarHold[]
  asks: ExtensionAsk[]
}

const num = (value: unknown, fallback = 0) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback)
type Doc = Record<string, unknown> & { guest?: { composition?: { numberOfGuests?: number } }; pricing?: { nightlyRate?: number } }

/** Bookings from `since` on (a stay that ends today or later): the calendar's window and any replacement's nights. */
export async function loadCalendar(since: string): Promise<CalendarData> {
  const [units, properties, reservations, jobs, offers, asks] = await Promise.all([
    supabase.from('units').select('resource_id, name, parent_pms_id, doc').order('name'),
    supabase.from('properties').select('resource_id, layer, pms_id, doc'),
    supabase
      .from('reservations')
      .select('resource_id, unit_resource_id, guest_full_name, channel_name, arrival_date, departure_date, lifecycle_state, payment_state, doc')
      .gte('departure_date', since),
    supabase.from('jobs').select('id, reservation_resource_id, status, waiting_for, title, details, created_at').eq('kind', 'move'),
    supabase.from('offers').select('id, job_id, unit_resource_id, nights_from, nights_to, status').in('status', ['open', 'accepted']),
    supabase.rpc('central_ops_extension_asks'),
  ])
  for (const r of [units, properties, reservations, jobs, offers, asks]) if (r.error) throw new Error(r.error.message)

  const byPms = new Map((properties.data ?? []).map((p) => [p.pms_id, p]))
  const cityName = (pms: string) => {
    const city = byPms.get(pms.split('.')[0])
    const doc = city?.doc as { city?: string } | null
    return doc?.city ?? (pms.startsWith('7001') ? 'Berlin' : pms.startsWith('7002') ? 'Vienna' : pms.split('.')[0])
  }
  const flats: CalendarFlat[] = (units.data ?? []).map((u) => {
    const doc = u.doc as Doc
    const property = u.parent_pms_id.split('.').slice(0, 2).join('.')
    return {
      unitId: u.resource_id,
      name: u.name,
      city: cityName(u.parent_pms_id),
      buildingId: byPms.get(u.parent_pms_id)?.resource_id ?? null,
      propertyId: byPms.get(property)?.resource_id ?? null,
      bedrooms: num(doc.bedrooms),
      maxOccupancy: num(doc.maxOccupancy),
    }
  })
  const bookings: CalendarBooking[] = (reservations.data ?? []).map((r) => {
    const doc = r.doc as Doc
    return {
      reservationId: r.resource_id,
      unitId: r.unit_resource_id,
      guestName: r.guest_full_name,
      channel: r.channel_name,
      arrival: r.arrival_date,
      departure: r.departure_date,
      lifecycleState: r.lifecycle_state,
      paymentState: r.payment_state,
      createdAt: typeof doc.reservationCreatedAt === 'string' ? doc.reservationCreatedAt : null,
      guests: num(doc.guest?.composition?.numberOfGuests, 1),
      nightlyRate: num(doc.pricing?.nightlyRate),
      totalPaid: num(doc.totalPaid),
    }
  })
  const moves: CalendarMove[] = (jobs.data ?? [])
    .filter((j) => j.reservation_resource_id !== null)
    .map((j) => ({
      jobId: j.id,
      reservationId: j.reservation_resource_id!,
      status: j.status,
      waitingFor: j.waiting_for,
      title: j.title,
      details: j.details,
      createdAt: j.created_at,
    }))
  // An offer's stay: through its move job (Central Ops reads no cases).
  const stayOfJob = new Map(moves.map((m) => [m.jobId, m.reservationId]))
  const holds: CalendarHold[] = (offers.data ?? [])
    .filter((o) => o.unit_resource_id !== null)
    .map((o) => ({
      offerId: o.id,
      unitId: o.unit_resource_id!,
      reservationId: stayOfJob.get(o.job_id) ?? null,
      from: o.nights_from,
      to: o.nights_to,
      status: o.status as 'open' | 'accepted',
    }))
  return {
    flats,
    bookings,
    moves,
    holds,
    asks: (asks.data ?? []).map((a) => ({ caseId: a.case_id, reservationId: a.reservation_id, until: a.until, summary: a.summary, at: a.at })),
  }
}
