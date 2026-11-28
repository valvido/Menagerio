import { describe, expect, it } from 'vitest'
import type { MessageRow } from '../chat.ts'
import { callReducer, GREETING_ID, initialCall, orbFor, wantsMic, type CallEvent, type CallState } from '../voice-call.ts'

const msg = (id: string, author_kind: MessageRow['author_kind'], body: string, extra: Partial<MessageRow> = {}): MessageRow => ({
  id,
  author_kind,
  author_name: null,
  body,
  created_at: '2026-11-28T18:00:00+01:00',
  visibility: 'guest',
  ...extra,
})

const play = (events: CallEvent[], from: CallState = initialCall) => events.reduce(callReducer, from)

const EARLIER = msg('m0', 'agent', 'Welcome to Lindenhof!')
const QUESTION = msg('m1', 'guest', 'The heating is off')
const REPLY = msg('m2', 'agent', 'Try the thermostat reset first.')
const COLLEAGUE = msg('m3', 'colleague', 'Lena here, I’m on it.')

/** A call that is listening, with the conversation loaded as it was when it started. */
const listening = play([{ type: 'listening' }, { type: 'messages', rows: [EARLIER], loading: false }])

describe('a voice turn', () => {
  it('opens the mic and listens', () => {
    const s = play([{ type: 'listening' }])
    expect({ mode: s.mode, orb: orbFor(s, false), mic: wantsMic(s) }).toEqual({ mode: 'voice', orb: 'listen', mic: true })
  })

  it('shows what the guest says as they say it, and clears it once the turn is sent', () => {
    const heard = play([{ type: 'partial', text: 'The heating' }], listening).heard
    const sent = play([{ type: 'partial', text: 'The heating' }, { type: 'turn' }], listening).heard
    expect({ heard, sent }).toEqual({ heard: 'The heating', sent: '' })
  })

  it('thinks while the turn is on its way, then speaks the reply when it arrives', () => {
    const sent = play([{ type: 'turn' }], listening)
    const answered = play([{ type: 'messages', rows: [EARLIER, QUESTION, REPLY], loading: false }], sent)
    expect({ thinking: orbFor(sent, true), answered: orbFor(answered, false), speaking: answered.speaking }).toEqual({
      thinking: 'think',
      answered: 'speak',
      speaking: { id: 'm2', text: 'Try the thermostat reset first.' },
    })
  })

  it('goes back to listening once the reply was spoken', () => {
    const s = play([{ type: 'messages', rows: [EARLIER, REPLY], loading: false }, { type: 'spoken' }], listening)
    expect({ speaking: s.speaking, orb: orbFor(s, false) }).toEqual({ speaking: null, orb: 'listen' })
  })

  it('speaks several replies one after another, and a colleague’s too', () => {
    const s = play([{ type: 'messages', rows: [EARLIER, REPLY, COLLEAGUE], loading: false }], listening)
    const after = play([{ type: 'spoken' }], s)
    expect([s.speaking?.id, s.queue.map((r) => r.id), after.speaking?.id, after.queue]).toEqual(['m2', ['m3'], 'm3', []])
  })

  it('never reads out what was said before the call, or the guest’s own words, or internal notes', () => {
    const s = play(
      [
        { type: 'messages', rows: [EARLIER, QUESTION, msg('n1', 'agent', 'Internal: check boiler', { visibility: 'internal' }), msg('s1', 'system', 'Codes sent')], loading: false },
      ],
      listening,
    )
    expect({ speaking: s.speaking, queue: s.queue }).toEqual({ speaking: null, queue: [] })
  })

  it('waits for the conversation to load before deciding what is old', () => {
    const s = play([{ type: 'listening' }, { type: 'messages', rows: [], loading: true }, { type: 'messages', rows: [EARLIER], loading: false }])
    expect({ known: s.known, speaking: s.speaking }).toEqual({ known: ['m0'], speaking: null })
  })

  it('a reply that arrives twice is spoken once', () => {
    const s = play([{ type: 'messages', rows: [EARLIER, REPLY], loading: false }, { type: 'messages', rows: [EARLIER, REPLY], loading: false }], listening)
    expect({ speaking: s.speaking?.id, queue: s.queue }).toEqual({ speaking: 'm2', queue: [] })
  })
})

describe('talking over the agent', () => {
  it('stops the reply and drops the ones waiting, and listens again', () => {
    const s = play([{ type: 'messages', rows: [EARLIER, REPLY, COLLEAGUE], loading: false }, { type: 'guestTalked' }], listening)
    expect({ speaking: s.speaking, queue: s.queue, orb: orbFor(s, false) }).toEqual({ speaking: null, queue: [], orb: 'listen' })
  })
})

describe('falling back to typing', () => {
  it('without a mic the guest types, and still hears the answers', () => {
    const s = play([{ type: 'fellBack', reason: 'no_mic' }, { type: 'messages', rows: [EARLIER], loading: false }, { type: 'messages', rows: [EARLIER, REPLY], loading: false }])
    expect({ mode: s.mode, mic: wantsMic(s), speaking: s.speaking?.id }).toEqual({ mode: 'typed', mic: false, speaking: 'm2' })
  })

  it.each(['off', 'unavailable'] as const)('voice %s: the guest types and reads the answers, nothing is spoken', (reason) => {
    const s = play([{ type: 'fellBack', reason }, { type: 'messages', rows: [EARLIER], loading: false }, { type: 'messages', rows: [EARLIER, REPLY], loading: false }])
    expect({ mode: s.mode, canSpeak: s.canSpeak, speaking: s.speaking, orb: orbFor(s, false) }).toEqual({ mode: 'typed', canSpeak: false, speaking: null, orb: 'idle' })
  })

  it('a guest whose connection dropped can talk again; without a mic or a key, not', () => {
    const dropped = play([{ type: 'fellBack', reason: 'unavailable' }, { type: 'talkInstead' }], listening)
    const noMic = play([{ type: 'fellBack', reason: 'no_mic' }, { type: 'talkInstead' }], listening)
    const off = play([{ type: 'fellBack', reason: 'off' }, { type: 'talkInstead' }], listening)
    expect([[wantsMic(dropped), dropped.canSpeak], wantsMic(noMic), wantsMic(off)]).toEqual([[true, true], false, false])
  })

  it('when speaking fails the conversation goes on in silence', () => {
    const s = play([{ type: 'messages', rows: [EARLIER, REPLY, COLLEAGUE], loading: false }, { type: 'speechFailed' }], listening)
    expect({ canSpeak: s.canSpeak, speaking: s.speaking, queue: s.queue, mode: s.mode }).toEqual({ canSpeak: false, speaking: null, queue: [], mode: 'voice' })
  })
})

describe('pausing', () => {
  it('closes the mic, stops Arbio mid-sentence and forgets the half-heard words; tapping again listens again', () => {
    const talking = play([{ type: 'messages', rows: [EARLIER, REPLY, COLLEAGUE], loading: false }, { type: 'partial', text: 'The hea' }], listening)
    const paused = play([{ type: 'paused', paused: true }], talking)
    const resumed = play([{ type: 'paused', paused: false }], paused)
    expect({
      paused: { mic: wantsMic(paused), heard: paused.heard, speaking: paused.speaking, queue: paused.queue, orb: orbFor(paused, false) },
      resumed: { mic: wantsMic(resumed), orb: orbFor(resumed, false) },
    }).toEqual({ paused: { mic: false, heard: '', speaking: null, queue: [], orb: 'idle' }, resumed: { mic: true, orb: 'listen' } })
  })
})

describe('a reply while paused', () => {
  it('is not spoken, and the orb stays paused; it is not read out after resuming either', () => {
    const paused = play([{ type: 'paused', paused: true }, { type: 'messages', rows: [EARLIER, REPLY], loading: false }], listening)
    const resumed = play([{ type: 'paused', paused: false }], paused)
    expect({ speaking: paused.speaking, queue: paused.queue, orb: orbFor(paused, false), afterResume: resumed.speaking }).toEqual({
      speaking: null,
      queue: [],
      orb: 'idle',
      afterResume: null,
    })
  })
})

describe('Arbio speaks first', () => {
  it('greets once as the call opens, before any reply', () => {
    const s = play([{ type: 'greet', text: 'Hi Carlos' }, { type: 'greet', text: 'Hi Carlos' }, { type: 'messages', rows: [EARLIER], loading: false }, { type: 'messages', rows: [EARLIER, REPLY], loading: false }])
    expect({ speaking: s.speaking, queue: s.queue.map((r) => r.id) }).toEqual({ speaking: { id: GREETING_ID, text: 'Hi Carlos' }, queue: ['m2'] })
  })

  it('without voice the greeting is not spoken', () => {
    const s = play([{ type: 'fellBack', reason: 'off' }, { type: 'greet', text: 'Hi Carlos' }])
    expect({ speaking: s.speaking, greeted: s.greeted }).toEqual({ speaking: null, greeted: true })
  })
})
