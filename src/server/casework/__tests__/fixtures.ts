// People, stays and event builders from Arbio's data pack, for casework tests.
// Runs against the local Supabase with Arbio's data loaded (npm run db:reset).
import type { Actor, CaseEvent } from '../../../domain/events/index.ts'
import type { Pg } from '../../postgres/index.ts'

export const ANNA = 'rsv-3eeb36b503f1' // Lindenhof Loft 31, until 1 Dec
export const CAMILLE = 'rsv-02979f46a940' // Garden Flat 02, same building
export const DANIEL = 'rsv-198d6c3f0eda' // Lindenhof Studio 11, arrives tonight
export const PAST_GUEST = 'rsv-4a7cfdeb76a4' // completed, departed 12 Oct
export const AYLIN = '919ae209cf23eb045146fd17'
export const LENA = '80204b2637f39f058f9823c3'
export const GUEST_COMM = '6213096e4461829f8814e3d4'
export const JONAS = '8f743b3dd2a2a18bd68c8663'
export const SOPHIE = 'ee1603d1d91df0af67ac0065'
export const PM_BERLIN = '9b16942684b928b98f33f5f4'
export const PRIYA = '326e4d325e96b1ed479694dd' // Guest Experience
export const GUEST_EXPERIENCE = 'b3ec11eccd4788afec67f392'
export const KOWALCZYK = 'b70fe5232d0d2703da973a5d'

export const guest = (reservationId: string): Actor => ({ kind: 'guest', reservationId })
export const admin = (personId = AYLIN): Actor => ({ kind: 'colleague', personId, teamId: GUEST_COMM, role: 'admin' })
/** A Guest Experience colleague: an admin who does not talk to guests. */
export const guestExperience = (personId = PRIYA): Actor => ({ kind: 'colleague', personId, teamId: GUEST_EXPERIENCE, role: 'admin' })
export const management = (personId = JONAS): Actor => ({ kind: 'colleague', personId, teamId: PM_BERLIN, role: 'management' })

let n = 0
const START = new Date('2026-11-28T10:20:00+01:00').getTime()
/**
 * A whole event as parseEvent would make it, with a fresh id. Without `at`,
 * each event comes a second after the one before, from Saturday 10:20.
 */
export function event(actor: Actor, body: Record<string, unknown>, at?: string): CaseEvent {
  n += 1
  return { id: `test-${Date.now()}-${n}`, at: at ?? new Date(START + n * 1000).toISOString(), actor, ...body } as CaseEvent
}

export const said = (reservationId: string, text: string, at?: string) =>
  event(guest(reservationId), { type: 'guest.said', reservationId, text, channel: 'chat' }, at)

/** Reads inside the test's rolled-back transaction. */
export const query = <T = Record<string, unknown>>(pg: Pg, text: string, params: unknown[] = []) =>
  pg.transaction(async (tx) => (await tx.unsafe(text, params as never[])) as unknown as T[])

/**
 * A story that starts in a quiet building: in the building of `reservationId`, every
 * case still open is resolved and every open building job is cancelled, inside the
 * test's rolled-back transaction. The local database is shared with the admin mock
 * (npm run db:mock), the dev app and the e2e run, which all leave such rows behind:
 * a new report would join an open case instead of opening its own, and an open
 * building job keeps the building's flats out of a guest's move options.
 */
export async function quietBuildingOf(pg: Pg, reservationId: string, at: string) {
  const building = `(select u.parent_pms_id from reservations r join units u on u.resource_id = r.unit_resource_id where r.resource_id = $2)`
  await query(
    pg,
    `update cases c set status = 'resolved', resolved_at = $1, needs_you_reason = null
       from reservations r join units u on u.resource_id = r.unit_resource_id
      where r.resource_id = c.reservation_resource_id and c.status <> 'resolved' and u.parent_pms_id = ${building}`,
    [at, reservationId],
  )
  await query(
    pg,
    `update jobs j set status = 'cancelled', cancelled_at = $1, cancel_reason = 'Not part of this test', waiting_for = null
      where j.scope = 'multi_unit' and j.status not in ('done', 'cancelled')
        and j.property_resource_id in (select b.resource_id from properties b where b.pms_id = ${building})`,
    [at, reservationId],
  )
}

/** The open agent drafts on a case, oldest first. Guests never see drafts, so tests read them here. */
export const openDrafts = (pg: Pg, caseId: string) =>
  query<{ id: string; body: string }>(
    pg,
    `select id::text, body from messages where case_id = $1 and author_kind = 'agent' and draft_status = 'open' order by created_at`,
    [caseId],
  )

/** The case's Needs you reason, or null. */
export const needsYouReasonOf = async (pg: Pg, caseId: string) =>
  (await query<{ needs_you_reason: string | null }>(pg, `select needs_you_reason from cases where id = $1`, [caseId]))[0]?.needs_you_reason ?? null
