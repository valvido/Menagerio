// Where a job is, in words a person reads: the unit's name, the building's
// name, or "2 apartments in Lindenhof, back building". Pure, no I/O: the
// caller hands in the rows it loaded (properties, units, reservations).
//
// Arbio's places come in layers: city → property → building → unit. Buildings
// carry no name of their own in Arbio's data, so a building is called after
// its property ("Kanalblick"), with its own word ("back building", from its
// building door) when the property has more than one. Only if nothing is
// known does a raw id show.

/** A row of `properties` (city, property or building), as loaded. */
export type PlaceRecord = {
  resource_id: string
  layer: string
  pms_id: string
  parent_pms_id: string | null
  id_reference: string
  /** Arbio's full record; only profile.name and the building door step are read. */
  doc: unknown
}

/** A row of `units`, as loaded. */
export type UnitRecord = { resource_id: string; name: string; parent_pms_id: string }

/** What the helpers know about places: every row they may need, plus each reservation's unit. */
export type PlaceBook = {
  properties: readonly PlaceRecord[]
  units: readonly UnitRecord[]
  /** Reservation id → its unit id. */
  reservationUnits: ReadonlyMap<string, string>
}

/** The columns of a job that say what it covers (its scope target). */
export type JobScopeTarget = {
  scope: 'reservation' | 'unit' | 'multi_unit'
  reservation_resource_id: string | null
  unit_resource_id: string | null
  property_resource_id: string | null
}

export const emptyPlaceBook: PlaceBook = { properties: [], units: [], reservationUnits: new Map() }

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null

/** profile.name of a property or building, when it has one. */
function ownName(p: PlaceRecord): string | null {
  const name = record(record(p.doc)?.profile)?.name
  return typeof name === 'string' && name.trim() ? name.trim() : null
}

/** The building's own word, from the name of its building door step: "Back building door" → "back building". */
function buildingWord(b: PlaceRecord): string | null {
  const steps = record(record(b.doc)?.accessInfo)?.checkInSteps
  if (!Array.isArray(steps)) return null
  for (const step of steps) {
    const s = record(step)
    if (s?.accessPoint !== 'building_door' || typeof s.name !== 'string') continue
    // Only a name like "Back building door" names the building; "Pick up the keys" does not.
    const match = /^(.+?)\s+door$/i.exec(s.name.trim())
    const word = match?.[1]
    // "Building door" says nothing that tells two buildings apart.
    if (word && !/^building$/i.test(word)) return word.charAt(0).toLowerCase() + word.slice(1)
  }
  return null
}

/**
 * A building's name: its own, or its property's ("Kanalblick"), with the
 * building's own word when the property has several ("Lindenhof, back
 * building"; "Lindenhof, BLD-9012" when it has none). A property's name is
 * its own. Falls back to the id reference, then the resource id.
 */
export function buildingName(propertyId: string, book: PlaceBook): string {
  const place = book.properties.find((p) => p.resource_id === propertyId)
  if (!place) return propertyId
  const own = ownName(place)
  if (own) return own
  if (place.layer !== 'building') return place.id_reference || place.resource_id
  const parent = book.properties.find((p) => p.pms_id === place.parent_pms_id)
  const parentName = parent ? ownName(parent) : null
  if (!parentName) return place.id_reference || place.resource_id
  const siblings = book.properties.filter((p) => p.layer === 'building' && p.parent_pms_id === place.parent_pms_id)
  if (siblings.length <= 1) return parentName
  return `${parentName}, ${buildingWord(place) ?? place.id_reference}`
}

/** The units in a building, or in every building of a property. */
function unitsIn(place: PlaceRecord, book: PlaceBook): number {
  if (place.layer === 'building') return book.units.filter((u) => u.parent_pms_id === place.pms_id).length
  return book.units.filter((u) => u.parent_pms_id.startsWith(`${place.pms_id}.`)).length
}

const unitName = (unitId: string, book: PlaceBook) => book.units.find((u) => u.resource_id === unitId)?.name ?? unitId

/**
 * Where a job is, for staff: the unit's name for a reservation or a unit job,
 * "N apartments in <building>" for a multi-unit job (just the building's name
 * when its units are not known). Only staff read this: a guest's screen
 * speaks of their own apartment, never of a building's other flats.
 */
export function whereIsJob(job: JobScopeTarget, book: PlaceBook): string {
  if (job.scope === 'reservation' && job.reservation_resource_id) {
    const unitId = book.reservationUnits.get(job.reservation_resource_id)
    return unitId ? unitName(unitId, book) : job.reservation_resource_id
  }
  if (job.scope === 'unit' && job.unit_resource_id) return unitName(job.unit_resource_id, book)
  const propertyId = job.property_resource_id ?? job.unit_resource_id ?? job.reservation_resource_id ?? ''
  const place = book.properties.find((p) => p.resource_id === propertyId)
  if (!place) return propertyId
  const name = buildingName(propertyId, book)
  const n = unitsIn(place, book)
  if (n === 0) return name
  return `${n} ${n === 1 ? 'apartment' : 'apartments'} in ${name}`
}
