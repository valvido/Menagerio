import { describe, expect, it } from 'vitest'
import { briefFor, buildBrain } from '../index.ts'
import { IDS, email, note, repair, unitWith, world } from './world.ts'

const BRANDL = { name: 'HV Brandl', email: 'verwaltung@hv-brandl.example' }

// S01 and S04 in small: a boiler in Loft 31, heating work in the front building.
const brain = () =>
  buildBrain(
    world({
      units: [
        unitWith(IDS.loft31, { equipmentAndAmenities: [{ resourceId: 'ame-heater', name: 'Electric heater', status: 'operational', notes: 'Hallway cupboard' }, { resourceId: 'ame-smoke', name: 'Smoke detector', status: 'operational' }] }),
      ],
      knowledge: [
        note('kne-vaillant', 'Gastherme Vaillant: reset and error codes', 'F.28: press the reset button.', '2026-11-13T17:22:00+01:00', [IDS.loft31]),
        note('kne-lindenhof', 'Lindenhof: heating and hot water', 'Front building: central heating, run by the building management.', '2025-11-04T10:15:00+01:00', [IDS.lindenhof]),
        note('kne-shops', 'Berlin: Sundays and public holidays', 'Shops are closed on Sundays.', '2026-09-02T11:20:00+02:00', [IDS.berlin]),
        note('kne-vienna', 'Wien: Sonntag und Feiertage', 'Am Sonntag haben Supermärkte zu.', '2026-10-11T09:05:00+02:00', [IDS.vienna]),
      ],
      cleaningAndRepairs: [repair(1, IDS.loft31, 'No heating, gas boiler shows F.28', '2026-11-12', 'The boiler is from 2009, we recommend replacing it.', ['Haustechnik Kowalczyk'])],
      emails: [email('e1', 'Wartungsarbeiten Heizung Vorderhaus', 'Am 28.11.2026 gibt es im Vorderhaus Lindenhofer Str. 38 keine Heizung.', '2026-11-27T18:47:00+01:00', BRANDL)],
      rules: [
        { id: 'r1', category: 'building', title: 'Heating or hot water fails', applies_when: 'a guest reports no heating', agent_does: 'Open an urgent repair job', status: 'active' },
        { id: 'r2', category: 'building', title: 'Heating in summer', applies_when: 'heating is asked for in summer', agent_does: 'Explain', status: 'draft' },
      ],
    }),
  )

describe('the brief for a place', () => {
  it('a unit inherits what is known about its building, property and city, its own first', () => {
    const brief = briefFor(brain(), { placeId: IDS.loft31 })
    expect({
      layers: brief?.layers.map((l) => l.id),
      facts: brief?.facts.map((f) => [f.id, f.from.id]),
    }).toEqual({
      layers: [IDS.loft31, IDS.back, IDS.lindenhof, IDS.berlin],
      facts: [
        ['kne-vaillant', IDS.loft31],
        ['job:1', IDS.loft31],
        // Equipment that works and says nothing (the smoke detector) is left out.
        ['ame-heater', IDS.loft31],
        [`${IDS.loft31}#heating`, IDS.loft31],
        [`${IDS.back}#notes`, IDS.back],
        ['kne-lindenhof', IDS.lindenhof],
        [`${IDS.lindenhof}#notes`, IDS.lindenhof],
        ['kne-shops', IDS.berlin],
      ],
    })
  })

  it('with a topic it keeps only what is on that topic, and adds the active rules for it', () => {
    const brief = briefFor(brain(), { placeId: IDS.loft31, topic: 'heating' })
    expect({ facts: brief?.facts.map((f) => f.id), guidance: brief?.guidance.map((g) => g.id) }).toEqual({
      facts: ['kne-vaillant', 'job:1', 'ame-heater', `${IDS.loft31}#heating`, `${IDS.back}#notes`, 'kne-lindenhof'],
      guidance: ['rule:r1'],
    })
  })

  it('an announcement for the building reaches the units in it, and no other building', () => {
    const notices = (placeId: string) => briefFor(brain(), { placeId, topic: 'heating' })?.notices.map((n) => n.id)
    expect({ frontBuildingUnit: notices(IDS.studio11), backBuildingUnit: notices(IDS.loft31) }).toEqual({ frontBuildingUnit: ['email:e1'], backBuildingUnit: [] })
  })

  it('names who acts here: the team for the topic in this city, who is on call, the technician, the owner, the building management', () => {
    const brief = briefFor(brain(), { placeId: IDS.loft31, topic: 'heating' })
    expect(brief?.who.map((w) => [w.id, w.role])).toEqual([
      [IDS.guestComm, 'handles this'],
      [IDS.pmBerlin, 'handles this'],
      // Jonas's availability says Sophie is on call, not he. Vienna's team and technician are left out.
      [IDS.sophie, 'on call'],
      [IDS.kowalczyk, 'outside company'],
      [IDS.owner, 'owner'],
      [IDS.brandl, 'building management'],
    ])
  })

  it('shows what needs checking at the place, and marks the entries it concerns', () => {
    const withBrokenWasher = buildBrain(
      world({ units: [unitWith(IDS.kanalLoft, { equipmentAndAmenities: [{ resourceId: 'ame-washer', name: 'Washing machine', status: 'out_of_order' }], profile: { facilities: { laundry: 'Washing machine in the bathroom' } } })] }),
    )
    const brief = briefFor(withBrokenWasher, { placeId: IDS.kanalLoft })
    expect({
      watchOut: brief?.watchOut.map((f) => f.kind),
      marked: brief?.facts.filter((f) => f.needsChecking).map((f) => f.id),
      elsewhere: briefFor(withBrokenWasher, { placeId: IDS.workAndStay })?.watchOut,
      otherTopic: briefFor(withBrokenWasher, { placeId: IDS.kanalLoft, topic: 'heating' })?.watchOut,
    }).toEqual({ watchOut: ['not_working'], marked: [`${IDS.kanalLoft}#laundry`, 'ame-washer'], elsewhere: [], otherTopic: [] })
  })

  it('the agent is not given a knowledge entry that is unpublished or not marked AI eligible, a colleague is', () => {
    const internal = { ...note('kne-internal', 'Loft 31: heating, internal', 'Do not tell guests.', '2026-11-20T10:00:00+01:00', [IDS.loft31]), ai_eligible: false }
    const draft = { ...note('kne-draft', 'Loft 31: heating, draft', 'Not checked yet.', '2026-11-21T10:00:00+01:00', [IDS.loft31]), status: 'draft' }
    const b = buildBrain(world({ knowledge: [internal, draft, note('kne-ok', 'Loft 31: heating', 'Reset the boiler.', '2026-11-13T10:00:00+01:00', [IDS.loft31])] }))
    const notes = (reader: 'staff' | 'agent') => briefFor(b, { placeId: IDS.loft31, topic: 'heating', reader })?.facts.filter((f) => f.class === 'note').map((f) => f.id)
    expect({ staff: notes('staff'), agent: notes('agent') }).toEqual({ staff: ['kne-draft', 'kne-internal', 'kne-ok'], agent: ['kne-ok'] })
  })

  it('a finding that rests on a staff-only entry is not handed to the agent', () => {
    const old = { ...note('kne-wifi', 'Kanalblick 1.2 internet', 'WLAN: Kanalblick-12', '2025-06-12T12:30:00+02:00', [IDS.workAndStay]), ai_eligible: false }
    const b = buildBrain(world({ knowledge: [old], cleaningAndRepairs: [repair(7, IDS.workAndStay, 'Replace the router (wifi very slow)', '2026-11-15', 'New network KB12-5G.')] }))
    const kinds = (reader: 'staff' | 'agent') => briefFor(b, { placeId: IDS.workAndStay, reader })?.watchOut.length
    expect({ staff: (kinds('staff') ?? 0) > 0, agent: kinds('agent') }).toEqual({ staff: true, agent: 0 })
  })

  it('a double-booking finding reaches staff in the brief, never the agent (other guests stay private)', () => {
    const b = buildBrain(
      world({
        today: '2026-11-28',
        reservations: [
          { resource_id: 'rsv-mei', unit_resource_id: IDS.workAndStay, guest_full_name: 'Mei Tanaka', channel_name: 'airbnbOfficial', arrival_date: '2026-12-04', departure_date: '2026-12-07', lifecycle_state: 'confirmed', payment_state: 'paid' },
          { resource_id: 'rsv-robert', unit_resource_id: IDS.workAndStay, guest_full_name: 'Robert Kline', channel_name: 'expedia', arrival_date: '2026-12-03', departure_date: '2026-12-06', lifecycle_state: 'confirmed', payment_state: 'paid', doc: { reservationCreatedAt: '2026-11-26T22:14:00+01:00' } },
        ],
      }),
    )
    const kinds = (reader: 'staff' | 'agent') => briefFor(b, { placeId: IDS.workAndStay, reader })?.watchOut.map((f) => f.kind)
    expect({ staff: kinds('staff'), agent: kinds('agent') }).toEqual({ staff: ['double_booking'], agent: [] })
  })

  it('answers nothing for an id that is not a place', () => {
    expect([briefFor(brain(), { placeId: 'unt-gone' }), briefFor(brain(), { placeId: IDS.sophie })]).toEqual([null, null])
  })
})
