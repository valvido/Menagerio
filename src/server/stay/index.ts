// A guest's stay: the facts of their reservation, apartment and check-in, in a
// guest-safe copy (see guest-stay.ts). Guests cannot read Arbio's tables; this
// module reads them with the server's key and hands out only what is theirs.
import type { Clock } from '../clock/index.ts'
import { NOT_CURRENT_STATES } from '../sessions/index.ts'
import type { Db } from '../supabase/index.ts'
import { guestStay, type GuestStay, type StayRecords } from './guest-stay.ts'

export { berlinInstant, guestStay, type GuestStay, type StayRecords } from './guest-stay.ts'

export type Stay = {
  /**
   * The guest's stay at the server's time; 'ended' when the reservation was
   * cancelled, expired or a no-show since the guest signed in (nothing of it is
   * handed out then, no codes, address or wifi); null when it is unknown.
   * Throws when Supabase fails.
   */
  forReservation(reservationId: string): Promise<GuestStay | 'ended' | null>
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
        .select('resource_id, channel_reservation_id, lifecycle_state, arrival_date, departure_date, unit_resource_id, doc')
        .eq('resource_id', reservationId)
        .maybeSingle()
      const reservation = must(found, 'the reservation')
      if (!reservation) return null
      if ((NOT_CURRENT_STATES as readonly string[]).includes(reservation.lifecycle_state)) return 'ended'

      const [unit, codes] = await Promise.all([
        db.from('units').select('name, id_reference, parent_pms_id, doc').eq('resource_id', reservation.unit_resource_id).maybeSingle(),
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
