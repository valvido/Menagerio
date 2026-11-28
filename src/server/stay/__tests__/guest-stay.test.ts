import { describe, expect, it } from 'vitest'
import { berlinInstant, guestStay, type StayRecords } from '../index.ts'

// Daniel Okafor's stay in Lindenhof Studio 11 (S02), cut down to the fields
// that matter, with the internal ones the guest must never see left in.
const GATE = 'sml-66f47d830895'
const HOUSE = 'sml-32265bcdf9fd'
const FLAT = 'sml-a8eb8ee4c426'

const code = (lock: string, status = 'scheduled') => ({
  smart_lock_resource_id: lock,
  status,
  valid_from: '2026-11-28T15:00:00+01:00',
  valid_until: '2026-12-01T11:00:00+01:00',
  doc: { code: '833445', reservationResourceId: 'rsv-198d6c3f0eda' },
})

const step = (order: number, name: string, lock: string | null, extra: Record<string, unknown> = {}) => ({
  order,
  name,
  description: null,
  accessPoint: 'door',
  accessMethods: [{ type: 'pin_code', instructions: `Type your code at the ${name.toLowerCase()}.` }],
  lock: { classification: 'primary', smartLockResourceId: lock, defaultCode: null, isVisible: true },
  additionalInfo: 'Lock batteries changed 29.07.2026',
  ...extra,
})

function daniel(): StayRecords {
  return {
    reservation: {
      resource_id: 'rsv-198d6c3f0eda',
      channel_reservation_id: '5173388875',
      arrival_date: '2026-11-28',
      departure_date: '2026-12-01',
      doc: {
        checkInTime: '15:00',
        checkOutTime: '11:00',
        guest: { firstName: 'Daniel', lastName: 'Okafor', email: 'dokafor.775078@guest.booking.example', phone: '+234 000 789 3990' },
        pricing: { totalPrice: 352.02 },
        paymentState: 'awaiting_charge',
      },
    },
    unit: {
      name: 'Lindenhof Studio 11',
      id_reference: 'LST-7301',
      doc: {
        profile: {
          name: 'Lindenhof Studio 11',
          headline: 'Bright studio in the front building',
          locationInBuilding: 'Front building, 1st floor, door on the left',
          wifiDetails: { ssid: 'Lindenhof-11', password: 'Kastanie-2203', routerLocation: 'On the shelf next to the TV', instructions: null },
          technical: { heating: 'Radiators, central heating of the building (HV Brandl)' },
        },
        operationalInfo: {
          notes: 'Backup keybox in bike room, code 2580 (changed 10/2026?).',
          faqs: [
            { title: 'Hot water takes long', description: 'Let the water run for one minute.', category: 'guest' },
            { title: 'Owner wants photos', description: 'Send to the owner monthly.', category: 'internal' },
          ],
        },
        accessInfo: {
          checkInSteps: [
            step(3, 'Apartment door', FLAT),
            {
              order: 4,
              name: 'Backup key',
              accessMethods: [{ type: 'key_box', instructions: 'Key box in the bike room.' }],
              lock: { classification: 'backup', type: 'physical_key', smartLockResourceId: null },
            },
          ],
        },
      },
    },
    layers: [
      {
        layer: 'building',
        doc: {
          // Open by day, so no keypad method, but the stay has a code for its lock: it still takes the code.
          accessInfo: {
            checkInSteps: [step(2, 'Front building door', HOUSE, { accessMethods: [{ type: 'open_door', instructions: 'Open by day. From 22:00 use your code.' }] })],
          },
          operationalInfo: { notes: 'Boiler room in the basement, we have no key.' } },
      },
      {
        layer: 'property',
        doc: {
          profile: { address: { city: 'Berlin', fullAddress: 'Lindenhofer Straße 38, 10437 Berlin' } },
          accessInfo: { checkInSteps: [step(1, 'Courtyard gate', GATE)] },
          houseRules: { checkOutInstructions: [{ name: 'Keys', description: 'Nothing to return, the door codes stop working at check-out.' }] },
          pointOfContacts: [{ lastName: 'Lindenhof Grundbesitz GmbH', type: 'owner', phone: '+49 30 23125 724' }],
        },
      },
      { layer: 'city', doc: { city: 'Berlin', operationalInfo: { notes: 'City tax 7.5% is collected through the booking.' } } },
    ],
    accessCodes: [code(GATE), code(HOUSE), code(FLAT)],
  }
}

const at = (iso: string) => new Date(iso)
const codesOf = (records: StayRecords, now: string) => guestStay(records, at(now)).checkInSteps.map((s) => [s.name, s.code])

describe('the guest-safe copy of a stay', () => {
  it('at 23:47 on arrival night Daniel sees his stay, his steps in order and his code on every door', () => {
    expect(guestStay(daniel(), at('2026-11-28T23:47:00+01:00'))).toEqual({
      reservationId: 'rsv-198d6c3f0eda',
      bookingCode: '5173388875',
      guestFirstName: 'Daniel',
      apartment: {
        listingId: 'LST-7301',
        name: 'Lindenhof Studio 11',
        headline: 'Bright studio in the front building',
        address: 'Lindenhofer Straße 38, 10437 Berlin',
        city: 'Berlin',
        whereInBuilding: 'Front building, 1st floor, door on the left',
      },
      checkInAt: '2026-11-28T14:00:00.000Z',
      checkOutAt: '2026-12-01T10:00:00.000Z',
      nights: 3,
      phase: 'during',
      night: 1,
      wifi: { network: 'Lindenhof-11', password: 'Kastanie-2203', where: 'On the shelf next to the TV', note: null },
      checkInSteps: [
        { name: 'Courtyard gate', description: null, instructions: ['Type your code at the courtyard gate.'], code: '833445', takesCode: true, lockId: GATE },
        { name: 'Front building door', description: null, instructions: ['Open by day. From 22:00 use your code.'], code: '833445', takesCode: true, lockId: HOUSE },
        { name: 'Apartment door', description: null, instructions: ['Type your code at the apartment door.'], code: '833445', takesCode: true, lockId: FLAT },
      ],
      codes: { validFrom: '2026-11-28T14:00:00.000Z', validUntil: '2026-12-01T10:00:00.000Z', shown: true },
      checkOut: { instructions: [{ name: 'Keys', description: 'Nothing to return, the door codes stop working at check-out.' }] },
      faqs: [{ title: 'Hot water takes long', answer: 'Let the water run for one minute.' }],
      asOf: '2026-11-28T22:47:00.000Z',
    })
  })

  it('never carries internal notes, the key box code, the owner, lock notes or the guest’s contact details', () => {
    const json = JSON.stringify(guestStay(daniel(), at('2026-11-28T23:47:00+01:00')))
    for (const secret of ['2580', 'keybox', 'Key box', 'Backup', 'HV Brandl', 'Boiler', 'Grundbesitz', 'batteries', 'City tax', 'dokafor', '+234', 'Owner wants', '352']) {
      expect(json).not.toContain(secret)
    }
  })

  it.each([
    ['in the morning before check-in, no code yet', '2026-11-28T10:00:00+01:00', null],
    ['one minute before the codes start', '2026-11-28T14:59:00+01:00', null],
    ['from check-in time', '2026-11-28T15:00:00+01:00', '833445'],
    ['on the last morning before check-out', '2026-12-01T10:59:00+01:00', '833445'],
    ['from check-out time, gone again', '2026-12-01T11:00:00+01:00', null],
  ])('codes only while they are valid: %s', (_, now, expected) => {
    expect(codesOf(daniel(), now)).toEqual([
      ['Courtyard gate', expected],
      ['Front building door', expected],
      ['Apartment door', expected],
    ])
  })

  it('before check-in it says when the codes will start, without showing them', () => {
    const stay = guestStay(daniel(), at('2026-11-28T10:00:00+01:00'))
    expect({ phase: stay.phase, night: stay.night, codes: stay.codes }).toEqual({
      phase: 'before',
      night: null,
      codes: { validFrom: '2026-11-28T14:00:00.000Z', validUntil: '2026-12-01T10:00:00.000Z', shown: false },
    })
  })

  it('an expired or revoked code is not shown, even inside the stay', () => {
    const records = daniel()
    records.accessCodes = [code(GATE, 'expired'), code(HOUSE, 'revoked'), code(FLAT, 'active')]
    expect(codesOf(records, '2026-11-29T12:00:00+01:00')).toEqual([
      ['Courtyard gate', null],
      ['Front building door', null],
      ['Apartment door', '833445'],
    ])
  })

  it('a door with a fixed code shows it only between check-in and check-out', () => {
    const records = daniel()
    records.layers[0].doc = { accessInfo: { checkInSteps: [step(2, 'Building door', null, { lock: { classification: 'primary', defaultCode: '4471' } })] } }
    expect([
      codesOf(records, '2026-11-28T14:00:00+01:00')[1],
      codesOf(records, '2026-11-29T12:00:00+01:00')[1],
      codesOf(records, '2026-12-01T11:30:00+01:00')[1],
    ]).toEqual([
      ['Building door', null],
      ['Building door', '4471'],
      ['Building door', null],
    ])
  })

  it.each([
    ['the arrival night, after midnight', '2026-11-29T00:30:00+01:00', 'during', 1],
    ['the first full day, after noon', '2026-11-29T14:00:00+01:00', 'during', 2],
    ['the third day', '2026-11-30T20:00:00+01:00', 'during', 3],
    ['the morning of departure', '2026-12-01T09:00:00+01:00', 'during', 3],
    ['after check-out', '2026-12-01T12:00:00+01:00', 'after', null],
  ])('counts the nights: %s', (_, now, phase, night) => {
    const stay = guestStay(daniel(), at(now))
    expect({ phase: stay.phase, night: stay.night }).toEqual({ phase, night })
  })

  it('falls back to 15:00 and 11:00 when the record holds a check-in or check-out time it cannot read', () => {
    const records = daniel()
    const doc = records.reservation.doc as Record<string, unknown>
    doc.checkInTime = 'ab 15 Uhr'
    doc.checkOutTime = '25:00'
    const stay = guestStay(records, at('2026-11-28T23:47:00+01:00'))
    expect({ checkInAt: stay.checkInAt, checkOutAt: stay.checkOutAt }).toEqual({
      checkInAt: '2026-11-28T14:00:00.000Z',
      checkOutAt: '2026-12-01T10:00:00.000Z',
    })
  })

  it('takes the wifi from the building when the apartment has none', () => {
    const records = daniel()
    const unitDoc = records.unit.doc as { profile: { wifiDetails: unknown } }
    unitDoc.profile.wifiDetails = null
    records.layers[0].doc = { profile: { wifiDetails: { ssid: 'House-WLAN', password: 'pw' } } }
    expect(guestStay(records, at('2026-11-29T12:00:00+01:00')).wifi).toEqual({ network: 'House-WLAN', password: 'pw', where: null, note: null })
  })
})

describe('Berlin wall-clock time', () => {
  it.each([
    ['winter, UTC+1', '2026-11-28', '15:00', '2026-11-28T14:00:00.000Z'],
    ['summer, UTC+2', '2026-07-01', '15:00', '2026-07-01T13:00:00.000Z'],
    ['the night the clocks go back', '2026-10-25', '11:00', '2026-10-25T10:00:00.000Z'],
  ])('%s', (_, date, time, expected) => {
    expect(berlinInstant(date, time).toISOString()).toBe(expected)
  })
})
