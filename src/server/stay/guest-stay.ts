// What a guest may see of their stay: a guest-safe copy of Arbio's records.
// Pure: it gets the records and the time, and returns plain data. Guests cannot
// read Arbio's tables, because the same records hold internal notes, the key
// box code, the owner and other guests' codes.

import type { GuestStay } from '../../domain/stay.ts'

export type { GuestStay }

type Json = unknown
/** Arbio's records as stored in the `doc` column, plus the access codes of this reservation. */
export type StayRecords = {
  reservation: {
    resource_id: string
    channel_reservation_id: string
    arrival_date: string
    departure_date: string
    doc: Json
  }
  unit: { name: string; id_reference: string; doc: Json }
  /** The layers above the unit, nearest first: building, property, city. */
  layers: { layer: string; doc: Json }[]
  accessCodes: { smart_lock_resource_id: string; status: string; valid_from: string; valid_until: string; doc: Json }[]
}

const DAY_MS = 24 * 60 * 60_000
const NIGHT_TURNS_AT_NOON_MS = 12 * 60 * 60_000
const UNUSABLE_CODE = new Set(['expired', 'revoked', 'cancelled', 'deleted'])

// Reading loosely typed JSON ------------------------------------------------------

const obj = (v: Json): Record<string, Json> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, Json>) : {})
const arr = (v: Json): Json[] => (Array.isArray(v) ? v : [])
const str = (v: Json): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const path = (v: Json, ...keys: string[]): Json => keys.reduce<Json>((at, key) => obj(at)[key], v)

/** The first layer (unit first, then building, property, city) where `pick` finds a value. */
function inherited<T>(records: StayRecords, pick: (doc: Json) => T | null): T | null {
  for (const doc of [records.unit.doc, ...records.layers.map((l) => l.doc)]) {
    const found = pick(doc)
    if (found !== null && found !== undefined) return found
  }
  return null
}

/** A wall-clock time like '15:00' or '9:30', or null when the record holds something else. */
const wallTime = (v: Json): string | null => {
  const t = str(v)
  return t && /^([01]?\d|2[0-3]):[0-5]\d$/.test(t) ? t : null
}

// Berlin time -----------------------------------------------------------------------

/** The instant at a wall-clock date and time in Berlin, e.g. ('2026-11-28', '15:00'). */
export function berlinInstant(date: string, time: string): Date {
  const [h = '0', m = '0'] = time.split(':')
  const asUtc = Date.parse(`${date}T${h.padStart(2, '0')}:${m.padStart(2, '0')}:00Z`)
  // Berlin is UTC+1 or UTC+2: take the offset Berlin has at that moment.
  for (const offsetHours of [1, 2]) {
    const candidate = new Date(asUtc - offsetHours * 3600_000)
    const wall = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Berlin',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(candidate)
    if (wall === `${h.padStart(2, '0')}:${m.padStart(2, '0')}`) return candidate
  }
  return new Date(asUtc - 3600_000)
}

const berlinDay = (at: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS)

// The guest-safe copy -------------------------------------------------------------------

/**
 * Builds the guest's view of their stay at `now`. Only fields meant for guests
 * are copied, never whole records: no internal notes, no owner or contacts,
 * no lock details, no backup key (the agent gives it out when it is needed).
 * Door codes appear only while they are valid.
 */
export function guestStay(records: StayRecords, now: Date): GuestStay {
  const { reservation, unit } = records
  const doc = reservation.doc
  const checkIn = berlinInstant(reservation.arrival_date, wallTime(path(doc, 'checkInTime')) ?? '15:00')
  const checkOut = berlinInstant(reservation.departure_date, wallTime(path(doc, 'checkOutTime')) ?? '11:00')
  const nights = Math.max(daysBetween(reservation.arrival_date, reservation.departure_date), 0)
  const phase = now < checkIn ? 'before' : now < checkOut ? 'during' : 'after'
  // A night belongs to the evening it starts on: until noon it is still the night before.
  const nightOf = berlinDay(new Date(now.getTime() - NIGHT_TURNS_AT_NOON_MS))
  const night = phase === 'during' ? Math.min(Math.max(daysBetween(reservation.arrival_date, nightOf) + 1, 1), Math.max(nights, 1)) : null

  // Codes: the reservation's own codes per lock, or a door's fixed code, only while valid.
  const usable = records.accessCodes.filter((c) => !UNUSABLE_CODE.has(c.status))
  const validFrom = usable.length ? new Date(Math.min(...usable.map((c) => Date.parse(c.valid_from)))) : checkIn
  const validUntil = usable.length ? new Date(Math.max(...usable.map((c) => Date.parse(c.valid_until)))) : checkOut
  const codeFor = (lockId: string | null, fixedCode: string | null): string | null => {
    const own = lockId ? usable.find((c) => c.smart_lock_resource_id === lockId) : undefined
    if (own) {
      const valid = now >= new Date(own.valid_from) && now < new Date(own.valid_until)
      return valid ? str(path(own.doc, 'code')) : null
    }
    return fixedCode && now >= checkIn && now < checkOut ? fixedCode : null
  }

  const steps = [records.unit.doc, ...records.layers.map((l) => l.doc)]
    .flatMap((layerDoc) => arr(path(layerDoc, 'accessInfo', 'checkInSteps')))
    .filter((step) => str(path(step, 'lock', 'classification')) !== 'backup' && path(step, 'lock', 'isVisible') !== false)
    .sort((a, b) => Number(path(a, 'order') ?? 0) - Number(path(b, 'order') ?? 0))
    .map((step) => {
      const methods = arr(path(step, 'accessMethods'))
      const lockId = str(path(step, 'lock', 'smartLockResourceId'))
      const fixed = str(path(step, 'lock', 'defaultCode'))
      // A door takes a code when it has a keypad method, a fixed code, or this stay has a code for its lock
      // (the front building door is open by day and takes the code at night).
      const takesCode =
        methods.some((m) => ['pin_code', 'keypad'].includes(str(path(m, 'type')) ?? '')) ||
        fixed !== null ||
        usable.some((c) => c.smart_lock_resource_id === lockId)
      return {
        name: str(path(step, 'name')) ?? 'Door',
        description: str(path(step, 'description')),
        instructions: methods.map((m) => str(path(m, 'instructions'))).filter((s): s is string => s !== null),
        code: takesCode ? codeFor(lockId, fixed) : null,
        takesCode,
        lockId,
      }
    })

  const wifi = inherited(records, (d) => {
    const w = path(d, 'profile', 'wifiDetails')
    const network = str(path(w, 'ssid'))
    return network
      ? { network, password: str(path(w, 'password')), where: str(path(w, 'routerLocation')), note: str(path(w, 'instructions')) }
      : null
  })

  const address = inherited(records, (d) => str(path(d, 'profile', 'address', 'fullAddress')))
  const city = inherited(records, (d) => str(path(d, 'profile', 'address', 'city')) ?? str(path(d, 'city')))

  const checkOutInstructions =
    inherited(records, (d) => {
      const list = arr(path(d, 'houseRules', 'checkOutInstructions'))
        .map((i) => ({ name: str(path(i, 'name')), description: str(path(i, 'description')) }))
        .filter((i): i is { name: string; description: string } => i.name !== null && i.description !== null)
      return list.length ? list : null
    }) ?? []

  const faqs = arr(path(unit.doc, 'operationalInfo', 'faqs'))
    .filter((f) => str(path(f, 'category')) === 'guest')
    .map((f) => ({ title: str(path(f, 'title')), answer: str(path(f, 'description')) }))
    .filter((f): f is { title: string; answer: string } => f.title !== null && f.answer !== null)

  const codesShown = steps.some((s) => s.code !== null)

  return {
    reservationId: reservation.resource_id,
    bookingCode: reservation.channel_reservation_id,
    guestFirstName: str(path(doc, 'guest', 'firstName')) ?? '',
    apartment: {
      listingId: unit.id_reference,
      name: str(path(unit.doc, 'profile', 'name')) ?? unit.name,
      headline: str(path(unit.doc, 'profile', 'headline')),
      address,
      city,
      whereInBuilding: str(path(unit.doc, 'profile', 'locationInBuilding')),
    },
    checkInAt: checkIn.toISOString(),
    checkOutAt: checkOut.toISOString(),
    nights,
    phase,
    night,
    wifi,
    checkInSteps: steps,
    codes: { validFrom: validFrom.toISOString(), validUntil: validUntil.toISOString(), shown: codesShown },
    checkOut: { instructions: checkOutInstructions },
    faqs,
    asOf: now.toISOString(),
  }
}
