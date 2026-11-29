import { describe, expect, it } from 'vitest'
import { actorKey, decisionOptionsSchema, parseEvent, type Actor } from '../index.ts'

const AT = '2026-11-28T11:00:00+01:00'
const ANNA = 'rsv-3eeb36b503f1'
const SOPHIE = 'ee1603d1d91df0af67ac0065'
const PM_BERLIN = '9b16942684b928b98f33f5f4'
const KOWALCZYK = 'b70fe5232d0d2703da973a5d'

const guest: Actor = { kind: 'guest', reservationId: ANNA }
const admin: Actor = { kind: 'colleague', personId: '919ae209cf23eb045146fd17', teamId: '6213096e4461829f8814e3d4', role: 'admin' }
const management: Actor = { kind: 'colleague', personId: SOPHIE, teamId: PM_BERLIN, role: 'management' }
const partner: Actor = { kind: 'partner', personId: KOWALCZYK }
const timer: Actor = { kind: 'system', source: 'timer' }
const owner: Actor = { kind: 'owner', personId: '7744564f62565b04b93a2314' }

const said = { id: 'e1', type: 'guest.said', reservationId: ANNA, text: 'The heating is off.', channel: 'chat' }
const tookOver = { id: 'e2', type: 'staff.tookOver', caseId: 'C-2040' }
const take = { id: 'e3', type: 'job.changed', jobId: 'J-5120', change: { kind: 'take' } }
const timePassed = { id: 'e4', type: 'time.passed', jobId: 'J-5120', reason: 'due' }
const partnerCall = { id: 'e5', type: 'partner.reported', jobId: 'J-5120', from: 'Haustechnik Kowalczyk', channel: 'phone', text: 'Arrives 19:15' }
const lock = { id: 'e6', type: 'device.reported', lockId: 'lock-1', report: 'battery_critical' }
const ownerChoose = { id: 'e9', type: 'owner.answered', jobId: 'J-5120', answer: { kind: 'choose', optionId: 'monday', inWriting: true }, signedAs: 'Frau Weiß' }
const ownerCall = { id: 'e10', type: 'owner.answered', jobId: 'J-5120', answer: { kind: 'call' }, signedAs: 'Frau Weiß' }
const finops: Actor = { kind: 'colleague', personId: 'b70a98b6b1274b9dba32e5ec', teamId: 'b21db76907404416e650f22c', role: 'finops' }
const refund = { id: 'e11', type: 'money.requested', item: { kind: 'refund', reservationId: ANNA, amountEur: 236, reason: '2 nights, heating off', caseId: 'C-2040' } }
const claim = { id: 'e12', type: 'money.requested', item: { kind: 'deposit_claim', reservationId: ANNA, amountEur: 120, reason: 'Wine stain on the sofa', photoPaths: ['cleaning/J-5130/sofa.jpg'] } }
const paid = { id: 'e13', type: 'money.done', itemId: 'M-1001' }
const openJob = (job: object, extra: object = {}) => ({
  id: 'e7',
  type: 'job.opened',
  job: { kind: 'repair', title: 'Heating technician', target: { scope: 'unit', unitId: 'unt-a80ad179fd0b' }, handedToId: PM_BERLIN, urgency: 'urgent', ...job },
  ...extra,
})

const reasonOf = (body: unknown, actor: Actor) => {
  const result = parseEvent(body, actor, AT)
  return result.ok ? 'ok' : result.reason
}

describe('parseEvent', () => {
  it('stamps a valid body with the time and the sender from the session', () => {
    expect(parseEvent(said, guest, AT)).toEqual({ ok: true, event: { ...said, at: AT, actor: guest } })
  })

  it('takes a guest message of only photos from their own reservation', () => {
    const photo = { ...said, text: ' ', photos: [`${ANNA}/0f8b9a52-6d1e-4c3a-9b7e-2a4c6d8e0f12.jpg`] }
    expect(parseEvent(photo, guest, AT)).toEqual({ ok: true, event: { ...photo, text: '', at: AT, actor: guest } })
  })

  it.each([
    ['an unknown event type', { id: 'e1', type: 'guest.shouted', reservationId: ANNA, text: 'hi', channel: 'chat' }],
    ['a body that is not an object', 'guest.said'],
    ['a guest event without a reservation', { id: 'e1', type: 'guest.said', text: 'hi', channel: 'chat' }],
    ['a body that brings its own sender', { ...said, actor: { kind: 'colleague', personId: SOPHIE, teamId: PM_BERLIN, role: 'admin' } }],
    ['a body that brings its own time', { ...said, at: AT }],
    ['a message of only spaces', { ...said, text: '   ' }],
    ['a message with neither text nor photos', { ...said, text: '', photos: [] }],
    ['a photo path outside any reservation folder', { ...said, photos: ['../secrets.jpg'] }],
    ['a photo that is not an image file', { ...said, photos: [`${ANNA}/0f8b9a52-6d1e-4c3a-9b7e-2a4c6d8e0f12.pdf`] }],
    ['more than four photos on one message', { ...said, photos: Array.from({ length: 5 }, (_, i) => `${ANNA}/0f8b9a52-6d1e-4c3a-9b7e-2a4c6d8e0f1${i}.jpg`) }],
    ['an event id with a space', { ...said, id: 'event 1' }],
    ['an event without an id', { ...said, id: undefined }],
    ['a case id in the wrong format', { ...tookOver, caseId: '2040' }],
    ['a timer about neither a case nor a job', { id: 'e4', type: 'time.passed', reason: 'due' }],
    ['a partner report about neither a job nor a case', { ...partnerCall, jobId: undefined }],
    ['an unknown job change', { ...take, change: { kind: 'finish' } }],
    ['a job stage that does not exist', { ...take, change: { kind: 'stage', stage: 'arrived' } }],
    ['a booking time without a time zone', { ...take, change: { kind: 'dispatch', toId: KOWALCZYK, bookedFor: '2026-11-28T19:15:00' } }],
    ['a multi-unit job on a unit', openJob({ target: { scope: 'multi_unit', propertyId: 'unt-a80ad179fd0b' } })],
    ['a unit job that names a building', openJob({ target: { scope: 'unit', propertyId: 'bld-650cdd7b0c00' } })],
    ['a job with a status set by hand', openJob({ status: 'done' })],
    ['a decision without options', openJob({ decisionOptions: [] })],
    ['an owner choosing without agreeing in writing', { ...ownerChoose, answer: { kind: 'choose', optionId: 'monday' } }],
    ['an owner "agreeing" with false', { ...ownerChoose, answer: { kind: 'choose', optionId: 'monday', inWriting: false } }],
    ['an owner answer without a name', { ...ownerChoose, signedAs: '  ' }],
    ['an owner answer with a name too long to be one', { ...ownerChoose, signedAs: 'x'.repeat(201) }],
    ['an owner answer that is neither a choice nor a call', { ...ownerChoose, answer: { kind: 'refuse' } }],
    ['a refund of nothing', { ...refund, item: { ...refund.item, amountEur: 0 } }],
    ['a refund without a reason', { ...refund, item: { ...refund.item, reason: ' ' } }],
    ['a refund with photos', { ...refund, item: { ...refund.item, photoPaths: ['a.jpg'] } }],
    ['a payment requested by hand: payments follow the bookings', { ...refund, item: { ...refund.item, kind: 'payment' } }],
    ['a money item id in the wrong format', { ...paid, itemId: '1001' }],
  ])('rejects %s as invalid', (_, body) => {
    expect(reasonOf(body, admin)).toBe('invalid')
  })

  it.each([
    ['a guest speaking for another reservation', { ...said, reservationId: 'rsv-02979f46a940' }, guest],
    ['a guest attaching another guest’s photo', { ...said, photos: ['rsv-02979f46a940/0f8b9a52-6d1e-4c3a-9b7e-2a4c6d8e0f12.jpg'] }, guest],
    ['a guest taking over a case', tookOver, guest],
    ['a guest moving a job', take, guest],
    ['Property Management writing to the guest', { id: 'e8', type: 'staff.said', caseId: 'C-2040', text: 'Hi' }, management],
    ['Property Management taking over the conversation', tookOver, management],
    ['a colleague posing as the guest', said, admin],
    ['a colleague faking a lock alert', lock, admin],
    ['a colleague faking a timer', timePassed, management],
    ['an outside company moving a job', take, partner],
    ['a timer writing as the guest', said, timer],
    ['Property Management answering as the owner', ownerChoose, management],
    ['a guest answering as the owner', ownerCall, guest],
    ['an owner moving a job', take, owner],
    ['an owner recording their own consent as Property Management would', { ...take, change: { kind: 'ownerConsent', consent: 'given' } }, owner],
    ['an owner writing to the guest', said, owner],
    ['FinOps approving its own refund', refund, finops],
    ['a guest asking for their own refund', refund, guest],
    ['Guest Experience marking a refund paid', paid, admin],
    ['Property Management marking a claim done', paid, management],
    ['FinOps writing to the guest', { id: 'e8', type: 'staff.said', caseId: 'C-2040', text: 'Hi' }, finops],
  ])('forbids %s', (_, body, actor) => {
    expect(reasonOf(body, actor)).toBe('forbidden')
  })

  it.each([
    ['Guest Communication takes over', tookOver, admin],
    ['Property Management takes a job', take, management],
    ['Property Management opens a follow-up job', openJob({ followsJobId: 'J-5120' }), management],
    ['Guest Communication moves a job on', take, admin],
    ['a technician calls about a job', partnerCall, partner],
    ['the world player replays a technician call', partnerCall, { kind: 'system', source: 'world' } as Actor],
    ['a lock reports a dying battery', lock, { kind: 'system', source: 'lock' } as Actor],
    ['a job falls due', timePassed, timer],
    ['the owner chooses an option in writing', ownerChoose, owner],
    ['the owner asks for a call first', ownerCall, owner],
    ['Property Management asks the owner', { ...take, change: { kind: 'askOwner' } }, management],
    ['Guest Experience hands FinOps a refund', refund, admin],
    ['Property Management hands FinOps a deposit claim', claim, management],
    ['FinOps marks a refund paid', paid, finops],
  ])('accepts: %s', (_, body, actor) => {
    expect(reasonOf(body, actor)).toBe('ok')
  })

  it('opens a job for no case when none is named', () => {
    const result = parseEvent(openJob({}), admin, AT)
    expect(result.ok && result.event.type === 'job.opened' && result.event.caseIds).toEqual([])
  })
})

describe('decision options', () => {
  it('needs the owner only when an option says so', () => {
    expect(decisionOptionsSchema.parse([
      { id: 'today', label: 'Today 16:00, weekend surcharge', costEur: 180, when: '2026-11-28T16:00:00+01:00' },
      { id: 'replace', label: 'New boiler', costEur: 2400, needsOwnerConsent: true },
    ])).toEqual([
      { id: 'today', label: 'Today 16:00, weekend surcharge', costEur: 180, when: '2026-11-28T16:00:00+01:00', needsOwnerConsent: false },
      { id: 'replace', label: 'New boiler', costEur: 2400, needsOwnerConsent: true },
    ])
  })

  it.each([
    ['no options', []],
    ['the same option twice', [{ id: 'today', label: 'Today' }, { id: 'today', label: 'Today again' }]],
    ['a negative cost', [{ id: 'today', label: 'Today', costEur: -5 }]],
  ])('refuses %s', (_, options) => {
    expect(decisionOptionsSchema.safeParse(options).success).toBe(false)
  })
})

describe('actorKey', () => {
  // The same check as handled_events.actor in the database.
  const DB_ACTOR = /^[a-z]+(:[A-Za-z0-9._-]+)?$/

  it('gives every sender its own key, in the form the database accepts', () => {
    const actors = [guest, { kind: 'guest', reservationId: 'rsv-02979f46a940' } as Actor, admin, management, partner, timer, owner]
    const keys = actors.map(actorKey)
    expect({ distinct: new Set(keys).size, allValid: keys.every((key) => DB_ACTOR.test(key)) }).toEqual({ distinct: actors.length, allValid: true })
  })
})
