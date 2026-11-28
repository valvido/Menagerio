import { describe, expect, it } from 'vitest'
import type { DecisionOption } from '../../../../domain/events'
import { answerFrom, earlierRepairs, greeting, guestsNow, monthOf, optionsOf, requestState, signature, type OwnerRequest } from '../logic'

const OPTIONS: DecisionOption[] = [
  { id: 'monday', label: 'Repair Monday 08:00', costEur: 240, needsOwnerConsent: false },
  { id: 'replace', label: 'Replace the boiler', costEur: 4200, needsOwnerConsent: true },
]

const request = (over: Partial<OwnerRequest> = {}): OwnerRequest => ({
  job_id: 'J-1',
  case_id: 'C-2040',
  flat: 'Lindenhof Loft 31',
  title: 'Gas boiler',
  details: 'F.28 · ignition electrode',
  technician: 'Haustechnik Kowalczyk',
  earlier: [],
  guests_now: null,
  options: OPTIONS,
  decision: null,
  consent: 'asked',
  asked_at: '2026-11-28T10:00:00Z',
  open: true,
  choice: null,
  signed_as: null,
  call_asked_at: null,
  ...over,
})

describe('what the owner may send', () => {
  const form = (over: Partial<Parameters<typeof answerFrom>[0]> = {}) => ({ choice: 'monday', name: 'Frau Weiß', agreed: true, ...over })

  it('an option, signed and agreed in writing, is sent as the owner chose it', () => {
    expect(answerFrom(form({ name: '  Frau Weiß  ' }), OPTIONS)).toEqual({
      ok: true,
      answer: { kind: 'choose', optionId: 'monday', inWriting: true },
      signedAs: 'Frau Weiß',
    })
  })

  it('"Call me first" needs only the name, not the written agreement', () => {
    expect(answerFrom(form({ choice: 'call', agreed: false }), OPTIONS)).toEqual({ ok: true, answer: { kind: 'call' }, signedAs: 'Frau Weiß' })
  })

  it.each([
    ['nothing chosen', form({ choice: null })],
    ['no name', form({ name: '   ' })],
    ['a name longer than a name', form({ name: 'x'.repeat(201) })],
    ['an option without "I agree in writing"', form({ agreed: false })],
    ['an option the request does not have', form({ choice: 'tomorrow' })],
  ])('nothing is sent with %s', (_, f) => {
    expect(answerFrom(f, OPTIONS).ok).toBe(false)
  })
})

describe('where a request stands for the owner', () => {
  it.each([
    ['waiting for the answer', request(), 'open'],
    ['the owner asked for a call', request({ call_asked_at: '2026-11-28T10:30:00Z' }), 'call_asked'],
    ['the owner chose an option', request({ open: false, consent: 'given', choice: 'monday' }), 'answered'],
    ['decided without the owner choosing', request({ open: false, consent: 'given' }), 'closed'],
  ])('%s', (_, r, kind) => {
    expect(requestState(r).kind).toBe(kind)
  })

  it('stored options that are not well formed show no options', () => {
    expect(optionsOf(request({ options: [{ label: 'no id' }] }))).toEqual([])
  })
})

describe('what the owner reads about the flat', () => {
  it('counts the guests staying now without names, infants as children, until their departure', () => {
    expect([
      guestsNow({ adults: 2, children: 1, infants: 0, until: '2026-12-01' }),
      guestsNow({ adults: 1, children: 1, infants: 1 }),
      guestsNow({ adults: 0, children: 0 }),
      guestsNow(null),
    ]).toEqual(['2 adults and 1 child, until Tue 1 Dec', '1 adult and 2 children', null, null])
  })

  it('lists earlier repairs by date and skips entries without one', () => {
    expect(earlierRepairs([{ on: '2026-11-12', what: 'No heating, F.28' }, { what: 'no date' }, 'junk'])).toEqual(['12 Nov · No heating, F.28'])
  })

  it('fills in the signature from the person and the company, whichever is there', () => {
    expect([signature('Frau Weiß', 'Lindenhof Grundbesitz GmbH'), signature(null, 'Lindenhof Grundbesitz GmbH'), signature(' ', null)]).toEqual([
      'Frau Weiß, Lindenhof Grundbesitz GmbH',
      'Lindenhof Grundbesitz GmbH',
      '',
    ])
  })
})

describe('the time of day and month, in Berlin', () => {
  it('greets by the hour in Berlin, not the browser', () => {
    expect([
      greeting(new Date('2026-11-28T08:30:00Z'), 'Frau Weiß'), // 09:30 in Berlin
      greeting(new Date('2026-11-28T12:00:00Z'), null),
      greeting(new Date('2026-11-28T18:00:00Z'), null), // 19:00 in Berlin
    ]).toEqual(['Guten Morgen, Frau Weiß', 'Guten Tag', 'Guten Abend'])
  })

  it('the month follows the date in Berlin, 23:30 on 30 November is still November', () => {
    expect([monthOf(new Date('2026-11-30T22:30:00Z')).day, monthOf(new Date('2026-11-30T22:30:00Z')).name]).toEqual(['2026-11-30', 'November'])
    expect(monthOf(new Date('2026-11-30T23:30:00Z')).day).toBe('2026-12-01')
  })
})
