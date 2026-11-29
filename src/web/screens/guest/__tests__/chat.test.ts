import { describe, expect, it } from 'vitest'
import { agentStage, agentThinking, asksIfInside, chatItems, newPending, stillPending, type EventRow, type MessageRow, type Pending } from '../chat.ts'

const msg = (id: string, author_kind: MessageRow['author_kind'], body: string, created_at: string, extra: Partial<MessageRow> = {}): MessageRow => ({
  id,
  author_kind,
  author_name: null,
  body,
  created_at,
  visibility: 'guest',
  ...extra,
})
const event = (id: number, guest_line: string | null, occurred_at: string, visibility: EventRow['visibility'] = 'guest'): EventRow => ({
  id,
  guest_line,
  occurred_at,
  visibility,
})
const pending = (id: string, text: string, waitsFor = 1, state: Pending['state'] = 'sending', repliesBefore = 0): Pending => ({ id, text, waitsFor, state, repliesBefore })

const STUCK = 'I’m at the apartment door and the code doesn’t work'

describe('the guest’s chat', () => {
  it('shows messages and guest-visible event lines in time order, each in its own voice', () => {
    const items = chatItems(
      [
        msg('m1', 'guest', STUCK, '2026-11-28T23:47:00+01:00'),
        msg('m2', 'agent', 'I’m sorry, Daniel. Let me open the door for you.', '2026-11-28T23:47:05+01:00'),
        msg('m3', 'colleague', 'Hi Daniel, Marek here. I’m calling you now.', '2026-11-28T23:52:00+01:00', { author_name: 'Marek' }),
      ],
      [event(7, 'Request C-2041 opened', '2026-11-28T23:47:03+01:00'), event(8, null, '2026-11-28T23:48:00+01:00')],
      [],
    )
    expect(items).toEqual([
      { kind: 'message', id: 'm1', from: 'guest', author: 'You', text: STUCK, at: '2026-11-28T23:47:00+01:00', photos: [] },
      { kind: 'line', id: 'event-7', text: 'Request C-2041 opened', at: '2026-11-28T23:47:03+01:00' },
      { kind: 'message', id: 'm2', from: 'agent', author: 'Arbio', text: 'I’m sorry, Daniel. Let me open the door for you.', at: '2026-11-28T23:47:05+01:00', photos: [] },
      { kind: 'message', id: 'm3', from: 'human', author: 'Marek', text: 'Hi Daniel, Marek here. I’m calling you now.', at: '2026-11-28T23:52:00+01:00', photos: [] },
    ])
  })

  it('never shows an internal message or event, even if one arrives', () => {
    const items = chatItems(
      [msg('m1', 'agent', 'Draft: offer 20 EUR', '2026-11-28T23:50:00+01:00', { visibility: 'internal' })],
      [event(9, 'Lock battery 5%', '2026-11-28T18:30:00+01:00', 'internal')],
      [],
    )
    expect(items).toEqual([])
  })

  it('at the same moment, the guest’s message comes before the answer', () => {
    const items = chatItems(
      [msg('reply', 'agent', 'On it', '2026-11-28T23:47:00+01:00'), msg('ask', 'guest', 'Help', '2026-11-28T23:47:00+01:00')],
      [],
      [],
    )
    expect(items.map((i) => i.id)).toEqual(['ask', 'reply'])
  })

  it('orders times as instants, whatever offset they came with', () => {
    const items = chatItems(
      [msg('late', 'agent', 'second', '2026-11-28T23:00:00+00:00'), msg('early', 'guest', 'first', '2026-11-28T23:30:00+01:00')],
      [],
      [],
    )
    expect(items.map((i) => i.id)).toEqual(['early', 'late'])
  })
})

describe('a message on its way', () => {
  const sent = msg('m9', 'guest', STUCK, '2026-11-28T23:47:00+01:00')

  it('stays at the end until the guest’s message arrives, then shows once', () => {
    const before = chatItems([], [], [pending('e1', STUCK)])
    const after = chatItems([sent], [], [pending('e1', STUCK)])
    expect({ before: before.map((i) => i.kind), after: after.map((i) => i.kind) }).toEqual({ before: ['pending'], after: ['message'] })
  })

  it('an earlier message with the same text does not count as its arrival', () => {
    const earlier = msg('m1', 'guest', 'Hello?', '2026-11-28T22:00:00+01:00')
    const p = newPending([earlier], [], 'e1', 'Hello?')
    expect({ waiting: stillPending([earlier], [p]).length, waitsFor: p.waitsFor }).toEqual({ waiting: 1, waitsFor: 2 })
  })

  it('two identical messages each wait for their own copy', () => {
    const first = newPending([], [], 'e1', 'Hello?')
    const second = newPending([], [first], 'e2', 'Hello?')
    const one = msg('m1', 'guest', 'Hello?', '2026-11-28T23:00:00+01:00')
    expect(stillPending([one], [first, second]).map((p) => p.id)).toEqual(['e2'])
  })

  it('the same text sent again after the first arrived waits for a new copy', () => {
    const one = msg('m1', 'guest', 'Hello?', '2026-11-28T23:00:00+01:00')
    const first = newPending([], [], 'e1', 'Hello?')
    const again = newPending([one], [first], 'e2', 'Hello?')
    const two = msg('m2', 'guest', 'Hello?', '2026-11-28T23:01:00+01:00')
    expect([stillPending([one], [first, again]).map((p) => p.id), stillPending([one, two], [first, again])]).toEqual([['e2'], []])
  })

  it('the agent is thinking while a message is being handled, not once it is sent or failed', () => {
    expect([agentThinking([], [pending('e1', 'a')]), agentThinking([], [pending('e1', 'a', 1, 'failed')]), agentThinking([], [pending('e1', 'a', 1, 'sent')]), agentThinking([], [])]).toEqual([
      true,
      false,
      false,
      false,
    ])
  })

  it('the guest waits for the agent until their message reached it, then the agent thinks until it answers', () => {
    const earlier = msg('m0', 'agent', 'Welcome to Berlin!', '2026-11-28T20:00:00+01:00')
    const asked = msg('m1', 'guest', STUCK, '2026-11-28T23:47:00+01:00')
    const answer = msg('m2', 'agent', 'Let me open the door for you.', '2026-11-28T23:47:09+01:00')
    // Sent when the chat had one answer (the welcome).
    const sending = [pending('e1', STUCK, 1, 'sending', 1)]
    expect({
      nothingSent: agentStage([earlier], []),
      onItsWay: agentStage([earlier], sending),
      reachedTheAgent: agentStage([earlier, asked], sending),
      answered: agentStage([earlier, asked, answer], sending),
      notSent: agentStage([earlier], [pending('e1', STUCK, 1, 'failed')]),
    }).toEqual({ nothingSent: 'none', onItsWay: 'waiting', reachedTheAgent: 'thinking', answered: 'none', notSent: 'none' })
  })

  it('the agent stops thinking once its answer is in the chat, while the request still runs', () => {
    const asked = msg('m1', 'guest', STUCK, '2026-11-28T23:47:00+01:00')
    const earlier = msg('m0', 'agent', 'Welcome to Berlin!', '2026-11-28T20:00:00+01:00')
    const answer = msg('m2', 'agent', 'Let me open the door for you.', '2026-11-28T23:47:09+01:00')
    const colleague = msg('m3', 'colleague', 'Marek here, calling you now.', '2026-11-28T23:47:09+01:00')
    const internal = msg('m4', 'agent', 'Internal note', '2026-11-28T23:47:10+01:00', { visibility: 'internal' })
    const sending = [pending('e1', STUCK, 1, 'sending', 1)]
    expect({
      notArrivedYet: agentThinking([earlier], sending),
      arrivedNoAnswer: agentThinking([earlier, asked], sending),
      answered: agentThinking([earlier, asked, answer], sending),
      colleagueAnswered: agentThinking([earlier, asked, colleague], sending),
      onlyInternalSinceThen: agentThinking([earlier, asked, internal], sending),
    }).toEqual({ notArrivedYet: true, arrivedNoAnswer: true, answered: false, colleagueAnswered: false, onlyInternalSinceThen: true })
  })

  // The hosted app: the clock is frozen and each server instance counts its rows' times from the same
  // moment, so a new message can be stamped earlier than answers that were already in the chat.
  it('the agent thinks until one more answer is in the chat, also when a new row carries an earlier time than older ones', () => {
    const at = (ms: number) => new Date(Date.UTC(2026, 10, 28, 9, 0, 0, ms)).toISOString()
    const before = [msg('m0', 'guest', 'Can I speak to a person?', at(0)), msg('m1', 'agent', 'A colleague has your case.', at(1)), msg('m2', 'agent', 'They will join this chat.', at(39))]
    const asked = msg('m3', 'guest', STUCK, at(1))
    const answer = msg('m4', 'agent', 'Let me open the door for you.', at(2))
    const sending = [newPending(before, [], 'e1', STUCK, 'voice')]
    expect({
      notedWhenSent: sending[0].repliesBefore,
      onItsWay: agentStage(before, sending),
      reachedTheAgent: agentStage([...before, asked], sending),
      answered: agentStage([...before, asked, answer], sending),
      handled: agentStage([...before, asked, answer], [{ ...sending[0], state: 'sent' }]),
    }).toEqual({ notedWhenSent: 2, onItsWay: 'waiting', reachedTheAgent: 'thinking', answered: 'none', handled: 'none' })
  })

  it('a second message sent after the first was answered is thought about on its own', () => {
    const asked = msg('m1', 'guest', STUCK, '2026-11-28T23:47:00+01:00')
    const answer = msg('m2', 'agent', 'Let me open the door for you.', '2026-11-28T23:47:09+01:00')
    const first = newPending([], [], 'e1', STUCK)
    const second = newPending([asked, answer], [first], 'e2', 'It still does not open')
    const again = msg('m3', 'guest', 'It still does not open', '2026-11-28T23:48:00+01:00')
    expect({
      firstAnswered: agentStage([asked, answer], [first]),
      secondReachedTheAgent: agentStage([asked, answer, again], [first, second]),
      secondAnswered: agentStage([asked, answer, again, msg('m4', 'agent', 'I am calling a colleague.', '2026-11-28T23:48:09+01:00')], [first, second]),
    }).toEqual({ firstAnswered: 'none', secondReachedTheAgent: 'thinking', secondAnswered: 'none' })
  })
})

// Package 17: the chat shows the agent opening the door, and asks whether the guest got in.
describe('when the agent opens the door', () => {
  const opened = { ...event(7, 'We opened your apartment door remotely.', '2026-11-28T23:48:00+01:00'), kind: 'door_unlock' }
  const answer = msg('m2', 'agent', 'I opened the apartment door for you remotely.', '2026-11-28T23:48:00+01:00')
  const stuck = msg('m1', 'guest', STUCK, '2026-11-28T23:47:00+01:00')

  it('the opening is a door card, after the agent says so', () => {
    expect(chatItems([stuck, answer], [opened], []).map((i) => [i.kind, i.id])).toEqual([
      ['message', 'm1'],
      ['message', 'm2'],
      ['door', 'event-7'],
    ])
  })

  it.each([
    ['right after the door opened', [stuck, answer], [], true],
    ['not once the guest wrote again', [stuck, answer, msg('m3', 'guest', 'Yes, I’m in', '2026-11-28T23:49:00+01:00')], [], false],
    ['not while the guest’s answer is on its way', [stuck, answer], [pending('p1', 'Yes, I’m in')], false],
  ])('offers "Yes, I\'m in" and "Still locked" %s', (_, messages, waiting, expected) => {
    expect(asksIfInside(chatItems(messages, [opened], waiting))).toBe(expected)
  })

  it('does not ask before any door was opened', () => {
    expect(asksIfInside(chatItems([stuck, answer], [event(8, 'We got your request.', '2026-11-28T23:47:30+01:00')], []))).toBe(false)
  })
})
