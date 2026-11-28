import { describe, expect, it } from 'vitest'
import { buildingName, whereIsJob, type JobScopeTarget, type PlaceBook, type PlaceRecord } from '../index.ts'

// A trimmed copy of Arbio's data: Lindenhof has a front and a back building,
// Kanalblick one building; buildings carry no name of their own.
const door = (name: string) => ({ accessInfo: { checkInSteps: [{ order: 2, name, accessPoint: 'building_door' }] }, profile: { photos: [] } })
const LINDENHOF: PlaceRecord = { resource_id: 'prp-0efd576848a5', layer: 'property', pms_id: '7001.7101', parent_pms_id: '7001', id_reference: 'PRP-9010', doc: { profile: { name: 'Lindenhof' } } }
const FRONT: PlaceRecord = { resource_id: 'bld-c4dd6b9eba2c', layer: 'building', pms_id: '7001.7101.7201', parent_pms_id: '7001.7101', id_reference: 'BLD-9011', doc: door('Front building door') }
const BACK: PlaceRecord = { resource_id: 'bld-650cdd7b0c00', layer: 'building', pms_id: '7001.7101.7202', parent_pms_id: '7001.7101', id_reference: 'BLD-9012', doc: door('Back building door') }
const KANALBLICK: PlaceRecord = { resource_id: 'prp-2907a8a99479', layer: 'property', pms_id: '7001.7102', parent_pms_id: '7001', id_reference: 'PRP-9020', doc: { profile: { name: 'Kanalblick' } } }
const KANAL_BUILDING: PlaceRecord = { resource_id: 'bld-51c890fc63a9', layer: 'building', pms_id: '7001.7102.7203', parent_pms_id: '7001.7102', id_reference: 'BLD-9021', doc: door('Building door') }

const BOOK: PlaceBook = {
  properties: [LINDENHOF, FRONT, BACK, KANALBLICK, KANAL_BUILDING],
  units: [
    { resource_id: 'unt-04d1cfc2733a', name: 'Lindenhof Studio 11', parent_pms_id: FRONT.pms_id },
    { resource_id: 'unt-6afae923ccc8', name: 'Lindenhof Balcony 21', parent_pms_id: FRONT.pms_id },
    { resource_id: 'unt-f781c5368a2e', name: 'Lindenhof Garden Flat 02', parent_pms_id: BACK.pms_id },
    { resource_id: 'unt-a80ad179fd0b', name: 'Lindenhof Loft 31', parent_pms_id: BACK.pms_id },
    { resource_id: 'unt-01c572fed84c', name: 'Kanalblick Loft', parent_pms_id: KANAL_BUILDING.pms_id },
  ],
  reservationUnits: new Map([['rsv-198d6c3f0eda', 'unt-04d1cfc2733a']]),
}

const target = (over: Partial<JobScopeTarget>): JobScopeTarget => ({
  scope: 'unit',
  reservation_resource_id: null,
  unit_resource_id: null,
  property_resource_id: null,
  ...over,
})

describe('where a job is', () => {
  it.each([
    ['a reservation job names the guest’s unit', target({ scope: 'reservation', reservation_resource_id: 'rsv-198d6c3f0eda' }), 'Lindenhof Studio 11'],
    ['a unit job names the unit', target({ scope: 'unit', unit_resource_id: 'unt-f781c5368a2e' }), 'Lindenhof Garden Flat 02'],
    ['a building job counts its apartments and names the building', target({ scope: 'multi_unit', property_resource_id: BACK.resource_id }), '2 apartments in Lindenhof, back building'],
    ['a building alone in its property takes the property’s name', target({ scope: 'multi_unit', property_resource_id: KANAL_BUILDING.resource_id }), '1 apartment in Kanalblick'],
    ['a whole property counts the apartments of all its buildings', target({ scope: 'multi_unit', property_resource_id: LINDENHOF.resource_id }), '4 apartments in Lindenhof'],
    ['an unknown unit shows its id', target({ scope: 'unit', unit_resource_id: 'unt-unknown' }), 'unt-unknown'],
    ['an unknown reservation shows its id', target({ scope: 'reservation', reservation_resource_id: 'rsv-unknown' }), 'rsv-unknown'],
    ['an unknown building shows its id', target({ scope: 'multi_unit', property_resource_id: 'bld-unknown' }), 'bld-unknown'],
  ])('%s', (_, job, expected) => {
    expect(whereIsJob(job, BOOK)).toBe(expected)
  })

  it('a building whose units are not loaded is named without a count', () => {
    expect(whereIsJob(target({ scope: 'multi_unit', property_resource_id: BACK.resource_id }), { ...BOOK, units: [] })).toBe('Lindenhof, back building')
  })
})

describe('a building’s name', () => {
  it.each([
    ['its own name wins', { ...BACK, doc: { profile: { name: 'Hinterhaus' } } }, [LINDENHOF, FRONT], 'Hinterhaus'],
    ['without a door word, two buildings are told apart by their reference', { ...BACK, doc: door('Building door') }, [LINDENHOF, FRONT], 'Lindenhof, BLD-9012'],
    ['a building door step that is not a door name is not a building word', { ...BACK, doc: door('Pick up the keys') }, [LINDENHOF, FRONT], 'Lindenhof, BLD-9012'],
    ['without a named property, the reference', BACK, [FRONT], 'BLD-9012'],
    ['a property is called by its own name', LINDENHOF, [], 'Lindenhof'],
  ])('%s', (_, place, others, expected) => {
    expect(buildingName(place.resource_id, { ...BOOK, properties: [place, ...others] })).toBe(expected)
  })

  it('an unknown place is its id', () => {
    expect(buildingName('bld-unknown', BOOK)).toBe('bld-unknown')
  })
})
