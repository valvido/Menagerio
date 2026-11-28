// A guest's stay: the facts of their reservation, apartment and check-in, in a
// guest-safe copy (see guest-stay.ts). Guests cannot read Arbio's tables; this
// module reads them with the server's key and hands out only what is theirs.
import type { Clock } from '../clock/index.ts'
import type { Db } from '../supabase/index.ts'
import { guestStay, type GuestStay, type StayRecords } from './guest-stay.ts'

export { berlinInstant, guestStay, type GuestStay, type StayRecords } from './guest-stay.ts'

export type Stay = {
  /** The guest's stay at the server's time, or null when the reservation is unknown. Throws when Supabase fails. */
  forReservation(reservationId: string): Promise<GuestStay | null>
}

export function createStay(deps: { db: Db; clock: Clock }): Stay {
  const { db, clock } = deps

  const must = <T>(result: { data: T | null; error: { message: string } | null }, what: string): T | null => {
    if (result.error) throw new Error(`reading ${what} failed: ${result.error.message}`)
    return result.data
  }

  return {
    async forReservation(reservationId) {
      const found = await db
        .from('reservations')
        .select('resource_id, channel_reservation_id, arrival_date, departure_date, unit_resource_id, doc')
        .eq('resource_id', reservationId)
        .maybeSingle()
      const reservation = must(found, 'the reservation')
      if (!reservation) return null

      const [unit, codes] = await Promise.all([
        db.from('units').select('name, parent_pms_id, doc').eq('resource_id', reservation.unit_resource_id).maybeSingle(),
        db
          .from('access_codes')
          .select('smart_lock_resource_id, status, valid_from, valid_until, doc')
          .eq('reservation_resource_id', reservationId),
      ])
      const unitRow = must(unit, 'the unit')
      if (!unitRow) return null

      // Building, property, city: pms ids are dotted paths, e.g. 7001.7101.7201 for a building.
      const parts = unitRow.parent_pms_id.split('.')
      const parentIds = parts.map((_, i) => parts.slice(0, i + 1).join('.')).reverse()
      const layers =
        must(await db.from('properties').select('pms_id, layer, doc').in('pms_id', parentIds), 'the building and property') ?? []
      layers.sort((a, b) => parentIds.indexOf(a.pms_id) - parentIds.indexOf(b.pms_id))

      const records: StayRecords = {
        reservation,
        unit: unitRow,
        layers,
        accessCodes: must(codes, 'the access codes') ?? [],
      }
      return guestStay(records, clock.now())
    },
  }
}
