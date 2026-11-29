import { describe, expect, it } from 'vitest'
import type { MessageRow } from '../chat.ts'
import { callReducer, GREETING_ID, initialCall, orbFor, tapFor, wantsMic, type CallEvent, type CallState } from '../voice-call.ts'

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

/** A call whose earlier messages loaded, idle and waiting for the guest to press to speak. */
const ready = play([{ type: 'messages', rows: [EARLIER], loading: false }])
/** A call where the guest pressed the orb and the mic is listening. */
const listening = play([{ type: 'startSpeaking' }, { type: 'listening' }], ready)

describe('a voice turn', () => {
  it('starts ready with the mic closed, and opens the mic once the guest presses to speak', () => {
    const started = play([{ type: 'startSpeaking' }])
    const active = play([{ type: 'listening' }], started)
    expect({
      initial: { mode: initialCall.mode, orb: orbFor(initialCall, false), mic: wantsMic(initialCall), tap: tapFor(initialCall, false) },
      active: { mode: active.mode, orb: orbFor(active, false), mic: wantsMic(active), tap: tapFor(active, false) },
    }).toEqual({
      initial: { mode: 'ready', orb: 'idle', mic: false, tap: 'start' },
      active: { mode: 'voice', orb: 'listen', mic: true, tap: 'stop' },
    })
  })

  it('shows what the guest says as they say it, and clears it once the turn is sent', () => {
    const heard = play([{ type: 'partial', text: 'The heating' }], listening).heard
    const sent = play([{ type: 'partial', text: 'The heating' }, { type: 'turn' }], listening)
    expect({ heard, sent: sent.heard, mode: sent.mode, mic: wantsMic(sent) }).toEqual({ heard: 'The heating', sent: '', mode: 'ready', mic: false })
  })

  it('thinks while the turn is on its way, and until the reply can be heard, then speaks it', () => {
    const sent = play([{ type: 'turn' }], listening)
    const answered = play([{ type: 'messages', rows: [EARLIER, QUESTION, REPLY], loading: false }], sent)
    const heard = play([{ type: 'audible' }], answered)
    expect({ thinking: orbFor(sent, true), answered: orbFor(answered, false), heard: orbFor(heard, false), speaking: heard.speaking }).toEqual({
      thinking: 'think',
      answered: 'think',
      heard: 'speak',
      speaking: { id: 'm2', text: 'Try the thermostat reset first.' },
    })
  })

  it('the next reply in the queue thinks again until its own sound starts', () => {
    const first = play([{ type: 'messages', rows: [EARLIER, REPLY, COLLEAGUE], loading: false }, { type: 'audible' }], ready)
    const second = play([{ type: 'spoken' }], first)
    expect({ first: orbFor(first, false), second: orbFor(second, false), speaking: second.speaking?.id }).toEqual({ first: 'speak', second: 'think', speaking: 'm3' })
  })

  it('returns to ready (mic closed) once the reply was spoken', () => {
    const s = play([{ type: 'messages', rows: [EARLIER, REPLY], loading: false }, { type: 'spoken' }], ready)
    expect({ speaking: s.speaking, orb: orbFor(s, false), mic: wantsMic(s) }).toEqual({ speaking: null, orb: 'idle', mic: false })
  })

  it('speaks several replies one after another, and a colleague’s too', () => {
    const s = play([{ type: 'messages', rows: [EARLIER, REPLY, COLLEAGUE], loading: false }], ready)
    const after = play([{ type: 'spoken' }], s)
    expect([s.speaking?.id, s.queue.map((r) => r.id), after.speaking?.id, after.queue]).toEqual(['m2', ['m3'], 'm3', []])
  })

  it('never reads out what was said before the call, or the guest’s own words, or internal notes', () => {
    const s = play(
      [
        { type: 'messages', rows: [EARLIER, QUESTION, msg('n1', 'agent', 'Internal: check boiler', { visibility: 'internal' }), msg('s1', 'system', 'Codes sent')], loading: false },
      ],
      ready,
    )
    expect({ speaking: s.speaking, queue: s.queue }).toEqual({ speaking: null, queue: [] })
  })

  it('waits for the conversation to load before deciding what is old', () => {
    const s = play([{ type: 'messages', rows: [], loading: true }, { type: 'messages', rows: [EARLIER], loading: false }])
    expect({ known: s.known, speaking: s.speaking }).toEqual({ known: ['m0'], speaking: null })
  })

  it('a reply that arrives twice is spoken once', () => {
    const s = play([{ type: 'messages', rows: [EARLIER, REPLY], loading: false }, { type: 'messages', rows: [EARLIER, REPLY], loading: false }], ready)
    expect({ speaking: s.speaking?.id, queue: s.queue }).toEqual({ speaking: 'm2', queue: [] })
  })
})

describe('taking turns', () => {
  it('keeps the mic closed while Arbio speaks and after it finishes until the guest presses again', () => {
    const speaking = play([{ type: 'messages', rows: [EARLIER, REPLY], loading: false }], ready)
    const done = play([{ type: 'spoken' }], speaking)
    expect([wantsMic(speaking), wantsMic(done)]).toEqual([false, false])
  })

  it('a silence after some words shows the hint; speaking again hides it; silence before any word does not', () => {
    const hinted = play([{ type: 'partial', text: 'The heating' }, { type: 'quiet' }], listening)
    const onAgain = play([{ type: 'partial', text: 'The heating is off' }], hinted)
    expect([hinted.quiet, onAgain.quiet, play([{ type: 'quiet' }], listening).quiet]).toEqual([true, false, false])
  })

  it.each([
    ['while ready, starts speaking', ready, false, 'start'],
    ['while Arbio speaks, interrupts it and starts speaking', play([{ type: 'greet', text: 'Hi' }]), false, 'interrupt'],
    ['while the mic is opening, stops', play([{ type: 'startSpeaking' }], ready), false, 'stop'],
    ['while the guest talks, stops and sends their turn', play([{ type: 'partial', text: 'The heating' }], listening), false, 'stop'],
    ['while listening to silence, stops too', listening, false, 'stop'],
    ['while Arbio thinks, does nothing', ready, true, 'none'],
    ['while the turn is closing, does nothing', play([{ type: 'ending' }], listening), false, 'none'],
    ['without voice, does nothing', play([{ type: 'fellBack', reason: 'off' }]), false, 'none'],
  ] as const)('a press on the orb %s', (_, s, thinking, tap) => {
    expect(tapFor(s, thinking)).toBe(tap)
  })

  it('pressing while Arbio speaks stops the reply and queue, and opens the mic', () => {
    const s = play([{ type: 'messages', rows: [EARLIER, REPLY, COLLEAGUE], loading: false }, { type: 'startSpeaking' }], ready)
    expect({ speaking: s.speaking, queue: s.queue, mic: wantsMic(s), orb: orbFor(s, false) }).toEqual({ speaking: null, queue: [], mic: true, orb: 'listen' })
  })

  it('keeps the mic open to flush while ending, then closes it once sent', () => {
    const ending = play([{ type: 'partial', text: 'The heating' }, { type: 'quiet' }, { type: 'ending' }], listening)
    const sent = play([{ type: 'turn' }], ending)
    expect({
      ending: { orb: orbFor(ending, false), mic: wantsMic(ending) },
      sent: { heard: sent.heard, quiet: sent.quiet, ending: sent.ending, mic: wantsMic(sent), orb: orbFor(sent, false) },
    }).toEqual({
      ending: { orb: 'think', mic: true },
      sent: { heard: '', quiet: false, ending: false, mic: false, orb: 'idle' },
    })
  })

  it('stopping with nothing said closes the mic and returns to ready', () => {
    const s = play([{ type: 'ending' }, { type: 'nothingSaid' }], listening)
    expect({ mic: wantsMic(s), orb: orbFor(s, false), tap: tapFor(s, false) }).toEqual({ mic: false, orb: 'idle', tap: 'start' })
  })

  it('a colleague’s message while the guest is mid-sentence waits until their turn is sent, then is spoken', () => {
    const talking = play([{ type: 'partial', text: 'The heating' }, { type: 'messages', rows: [EARLIER, COLLEAGUE], loading: false }], listening)
    const sent = play([{ type: 'ending' }, { type: 'turn' }], talking)
    expect({ waiting: talking.speaking, mic: wantsMic(talking), tap: tapFor(talking, false), after: sent.speaking?.id }).toEqual({
      waiting: null,
      mic: true,
      tap: 'stop',
      after: 'm3',
    })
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
    const s = play([{ type: 'messages', rows: [EARLIER, REPLY, COLLEAGUE], loading: false }, { type: 'speechFailed' }], ready)
    expect({ canSpeak: s.canSpeak, speaking: s.speaking, queue: s.queue, mode: s.mode }).toEqual({ canSpeak: false, speaking: null, queue: [], mode: 'ready' })
  })
})

describe('Arbio speaks first', () => {
  it('greets once as the call opens, before any reply', () => {
    const s = play([{ type: 'greet', text: 'Hi Carlos' }, { type: 'greet', text: 'Hi Carlos' }, { type: 'messages', rows: [EARLIER], loading: false }, { type: 'messages', rows: [EARLIER, REPLY], loading: false }])
    expect({ speaking: s.speaking, queue: s.queue.map((r) => r.id) }).toEqual({ speaking: { id: GREETING_ID, text: 'Hi Carlos' }, queue: ['m2'] })
  })

  it('shows the greeting as spoken while its sound loads: Arbio is not thinking about a hello', () => {
    expect(orbFor(play([{ type: 'greet', text: 'Hi Carlos' }]), false)).toBe('speak')
  })

  it('without voice the greeting is not spoken', () => {
    const s = play([{ type: 'fellBack', reason: 'off' }, { type: 'greet', text: 'Hi Carlos' }])
    expect({ speaking: s.speaking, greeted: s.greeted }).toEqual({ speaking: null, greeted: true })
  })
})

describe('a direct call with a colleague', () => {
  const direct = play([{ type: 'direct', on: true }], ready)

  it('stops Arbio mid-sentence and drops what was queued: the person speaks now', () => {
    const speaking = play([{ type: 'messages', rows: [EARLIER, REPLY, COLLEAGUE], loading: false }], ready)
    expect(speaking.speaking?.id).toBe(REPLY.id)
    expect(play([{ type: 'direct', on: true }], speaking)).toMatchObject({ direct: true, speaking: null, queue: [], mode: 'ready' })
  })

  it('never reads out the colleague’s words, which the guest heard in their own voice', () => {
    const after = play([{ type: 'messages', rows: [EARLIER, COLLEAGUE], loading: false }], direct)
    expect(after).toMatchObject({ speaking: null, queue: [], known: [EARLIER.id, COLLEAGUE.id] })
  })

  it('once the call is back with Arbio, new replies are spoken again, but not the ones heard on the call', () => {
    const heard = play([{ type: 'messages', rows: [EARLIER, COLLEAGUE], loading: false }], direct)
    const back = play([{ type: 'direct', on: false }, { type: 'messages', rows: [EARLIER, COLLEAGUE, REPLY], loading: false }], heard)
    expect(back.speaking?.id).toBe(REPLY.id)
  })

  it('Arbio does not greet a guest who is already talking to a person', () => {
    expect(play([{ type: 'greet', text: 'Hi' }], play([{ type: 'direct', on: true }]))).toMatchObject({ greeted: true, speaking: null, queue: [] })
  })
})
