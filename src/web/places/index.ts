// Every city, property, building and unit, for the staff apps to say where a
// job is (src/domain/places). A few dozen rows that never change while the app
// is open, so they load once. Row-level security lets only staff read them.
import type { PlaceRecord, UnitRecord } from '../../domain/places'
import { supabase } from '../session'

export type Places = { properties: PlaceRecord[]; units: UnitRecord[] }

export async function loadPlaces(): Promise<Places> {
  const [properties, units] = await Promise.all([
    supabase.from('properties').select('resource_id, layer, pms_id, parent_pms_id, id_reference, doc'),
    supabase.from('units').select('resource_id, name, parent_pms_id'),
  ])
  if (properties.error) throw new Error(properties.error.message)
  if (units.error) throw new Error(units.error.message)
  return { properties: properties.data, units: units.data }
}
