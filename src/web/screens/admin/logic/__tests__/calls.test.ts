import { describe, expect, it } from 'vitest'
import { callIsOn, callLength, callToShow, languageLine, transcript, type CallLineRow, type CallRow } from '../calls'

// Live assist's decisions: which call opens, when the sidebar shows a call is
// on, and how the transcript reads.

const MAREK = 'p-marek'
const AYLIN = 'p-aylin'
const call = (over: Partial<CallRow>): CallRow => ({
  id: 'call-1',
  case_id: 'C-1',
  reservation_resource_id: 'rsv-1',
  status: 'ringing',
  colleague_id: null,
  guest_language: 'pl',
  rang_at: '2026-11-28T13:05:00Z',
  answered_at: null,
  ended_at: null,
  summary: null,
  ...over,
})

describe('which call Live assist opens', () => {
  const ringingLate = call({ id: 'late', rang_at: '2026-11-28T13:10:00Z' })
  const ringingEarly = call({ id: 'early', rang_at: '2026-11-28T13:05:00Z' })
  const aylins = call({ id: 'aylins', status: 'live', colleague_id: AYLIN, answered_at: '2026-11-28T13:01:00Z' })
  const mine = call({ id: 'mine', status: 'live', colleague_id: MAREK, answered_at: '2026-11-28T13:02:00Z' })

  it.each([
    ['the call you are on, before any ringing one', [ringingEarly, mine], undefined, 'mine'],
    ['else the call ringing longest', [ringingLate, ringingEarly, aylins], undefined, 'early'],
    ['never another colleague\'s live call', [aylins], undefined, null],
    ['the call asked for by id, whatever it is', [aylins, mine], 'aylins', 'aylins'],
    ['nothing for an id that is not there', [mine], 'gone', null],
  ])('%s', (_, calls, id, expected) => {
    expect(callToShow(calls, MAREK, id)?.id ?? null).toBe(expected)
  })
})

describe('the sidebar dot', () => {
  it.each([
    ['a call rings for anyone', [call({})], true],
    ['you are on a call', [call({ status: 'live', colleague_id: MAREK })], true],
    ['only another colleague is on a call', [call({ status: 'live', colleague_id: AYLIN })], false],
    ['every call ended', [call({ status: 'ended', ended_at: '2026-11-28T13:20:00Z' })], false],
  ])('%s: %s', (_, calls, on) => {
    expect(callIsOn(calls, MAREK)).toBe(on)
  })
})

describe('the transcript', () => {
  const line = (over: Partial<CallLineRow>): CallLineRow => ({ id: 'l', call_id: 'call-1', speaker: 'guest', said: '', english: null, for_guest: null, at: '', ...over })

  it('reads in English in time order, with the guest\'s own words below a translated line', () => {
    expect(
      transcript(
        [
          line({ id: 'b', speaker: 'colleague', said: 'He comes at 16:00.', english: 'He comes at 16:00.', for_guest: 'Przyjdzie o 16:00.', at: '2026-11-28T13:06:00Z' }),
          line({ id: 'a', said: 'Jest zimno.', english: 'It is cold.', at: '2026-11-28T13:05:00Z' }),
          line({ id: 'c', said: 'Thank you.', english: 'Thank you.', at: '2026-11-28T13:07:00Z' }),
          line({ id: 'd', said: 'Do widzenia.', english: null, at: '2026-11-28T13:08:00Z' }),
        ],
        'Anna',
      ),
    ).toEqual([
      { id: 'a', who: 'Anna', mine: false, text: 'It is cold.', original: 'Jest zimno.', translating: false },
      { id: 'b', who: 'You', mine: true, text: 'He comes at 16:00.', original: null, translating: false },
      { id: 'c', who: 'Anna', mine: false, text: 'Thank you.', original: null, translating: false },
      { id: 'd', who: 'Anna', mine: false, text: 'Do widzenia.', original: null, translating: true },
    ])
  })
})

describe('labels that are logic', () => {
  it.each([
    ['pl', 'Polish → English'],
    ['en', 'English'],
    ['xx', 'XX → English'],
  ])('the language line for %s', (code, expected) => {
    expect(languageLine(code)).toBe(expected)
  })

  it.each([
    [0, '0:00'],
    [258_000, '4:18'],
    [3_725_000, '1:02:05'],
    [-5, '0:00'],
  ])('a call of %i ms lasts %s', (ms, expected) => {
    expect(callLength(ms)).toBe(expected)
  })
})
