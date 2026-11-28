// What doors needs to know about a stay, read from Arbio's records: when it
// starts and ends, the doors on its check-in steps and their locks, the backup
// key, and who is on call. Internal detail (the key box code) never leaves the
// server except to the guest, through the backup key rule.
import { atBerlin } from '../../../domain/time/index.ts'
import type { Tx } from '../../postgres/index.ts'
import { keyBoxCodeIn, type Colleague, type DoorName, type StayForDoors } from './rules.ts'

type Json = unknown
const obj = (v: Json): Record<string, Json> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, Json>) : {})
const arr = (v: Json): Json[] => (Array.isArray(v) ? v : [])
const str = (v: Json): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const path = (v: Json, ...keys: string[]): Json => keys.reduce<Json>((at, key) => obj(at)[key], v)
const wallTime = (v: Json, fallback: string) => {
  const t = str(v)
  return t && /^([01]?\d|2[0-3]):[0-5]\d$/.test(t) ? t.padStart(5, '0') : fallback
}

const DOORS: Record<string, DoorName> = { main_gate: 'gate', building_door: 'house_door', apartment_door: 'apartment_door' }

export type StayDoor = { door: DoorName; name: string; lockId: string | null }

export type StayDoors = StayForDoors & {
  unitId: string
  unitName: string
  guestName: string
  city: 'Berlin' | 'Vienna'
  /** When the guest said they arrive (estimatedArrivalTime), or check-in time. */
  arrivalAt: Date
  doors: StayDoor[]
  /** The backup key for the apartment door, when the unit has one. */
  backup: { where: string; code: string | null; door: DoorName } | null
  /** Other key box codes the team wrote down for this unit (knowledge entries), when they differ. */
  conflictingCodes: string[]
}

const NOT_CURRENT = ['cancelled', 'expired', 'no_show']

/** The stay's doors and times, or null for an unknown reservation. */
export async function loadStayDoors(tx: Tx, reservationId: string): Promise<StayDoors | null> {
  const [r] = await tx<
    { arrival: string; departure: string; lifecycle: string; doc: Json; unit_id: string; unit_name: string; unit_doc: Json; parent: string | null; guest: string }[]
  >`
    select r.arrival_date::text as arrival, r.departure_date::text as departure, r.lifecycle_state as lifecycle, r.doc,
           u.resource_id as unit_id, u.name as unit_name, u.doc as unit_doc, u.parent_pms_id as parent, r.guest_full_name as guest
    from reservations r join units u on u.resource_id = r.unit_resource_id where r.resource_id = ${reservationId}`
  if (!r) return null

  // The layers above the unit: building, property, city (pms ids "7001.7101.7201", "7001.7101", "7001").
  const parts = (r.parent ?? '').split('.').filter(Boolean)
  const pmsIds = parts.map((_, i) => parts.slice(0, i + 1).join('.'))
  const layers = pmsIds.length
    ? await tx<{ pms_id: string; id_reference: string | null; doc: Json }[]>`select pms_id, id_reference, doc from properties where pms_id = any(${pmsIds})`
    : []
  const cityCode = layers.find((l) => l.pms_id === parts[0])?.id_reference

  const steps = [r.unit_doc, ...layers.map((l) => l.doc)].flatMap((doc) => arr(path(doc, 'accessInfo', 'checkInSteps')))
  const doors: StayDoor[] = []
  let backup: StayDoors['backup'] = null
  for (const step of steps) {
    const door = DOORS[str(path(step, 'accessPoint')) ?? '']
    if (!door) continue
    if (str(path(step, 'lock', 'classification')) === 'backup') {
      const where = arr(path(step, 'accessMethods')).map((m) => str(path(m, 'instructions'))).find(Boolean) ?? null
      backup = { where: where ?? str(path(step, 'description')) ?? 'the key box', code: null, door }
    } else {
      doors.push({ door, name: str(path(step, 'name')) ?? door, lockId: str(path(step, 'lock', 'smartLockResourceId')) })
    }
  }

  const notes = str(path(r.unit_doc, 'operationalInfo', 'notes'))
  let conflictingCodes: string[] = []
  if (backup) {
    backup.code = keyBoxCodeIn(notes)
    const knowledge = await tx<{ body: string | null }[]>`
      select doc -> 'latestRevision' ->> 'bodyMarkdown' as body from knowledge
      where status = 'published' and doc -> 'links' @> ${tx.json([{ resourceId: r.unit_id }] as never)}`
    const codes = knowledge.map((k) => keyBoxCodeIn(k.body)).filter((c): c is string => c !== null)
    backup.code ??= codes[0] ?? null
    conflictingCodes = [...new Set(codes.filter((c) => c !== backup!.code))]
  }

  const checkInTime = wallTime(path(r.doc, 'checkInTime'), '15:00')
  const checkInAt = atBerlin(r.arrival, checkInTime)
  const estimated = wallTime(path(r.doc, 'guest', 'trip', 'estimatedArrivalTime'), checkInTime)
  return {
    reservationId,
    current: !NOT_CURRENT.includes(r.lifecycle),
    checkInAt,
    checkOutAt: atBerlin(r.departure, wallTime(path(r.doc, 'checkOutTime'), '11:00')),
    arrivalAt: atBerlin(r.arrival, estimated),
    unitId: r.unit_id,
    unitName: r.unit_name,
    guestName: r.guest,
    city: cityCode === 'VIE' ? 'Vienna' : 'Berlin',
    doors: doors.sort((a, b) => order(a.door) - order(b.door)),
    backup,
    conflictingCodes,
  }
}

const order = (door: DoorName) => ['gate', 'house_door', 'apartment_door'].indexOf(door)

/** How remote openings went in this stay so far: how many worked, and how the last one of each door ended. */
export async function openingsThisStay(tx: Tx, reservationId: string) {
  const rows = await tx<{ door: DoorName; result: 'opened' | 'unreachable' | 'refused' }[]>`
    select e.data ->> 'door' as door, e.data ->> 'result' as result from events e
    join cases c on c.id = e.case_id
    where c.reservation_resource_id = ${reservationId} and e.kind = 'door_unlock'
    order by e.occurred_at, e.id`
  const last = new Map<DoorName, (typeof rows)[number]['result']>()
  for (const row of rows) last.set(row.door, row.result)
  return { opened: rows.filter((r) => r.result === 'opened').length, last }
}

/** A team's colleagues with their availability and phone, from people. */
export async function colleaguesOf(tx: Tx, teamId: string): Promise<Colleague[]> {
  const rows = await tx<{ id: string; name: string; availability: string | null; phone: string | null }[]>`
    select id, name, doc -> 'attributes' ->> 'availability' as availability,
           (select c ->> 'value' from jsonb_array_elements(doc -> 'contacts') c where c ->> 'type' = 'phone' limit 1) as phone
    from people where parent_id = ${teamId} and type = 'Employee' and status = 'active' order by name`
  return rows.map((r) => ({ ...r, availability: r.availability ?? '' }))
}

/** Guest Communication: the team of the night phone. */
export async function guestCommunicationTeam(tx: Tx): Promise<string | null> {
  const [row] = await tx<{ id: string }[]>`select id from people where type = 'Team' and name like 'guest_comm%' order by name limit 1`
  return row?.id ?? null
}
