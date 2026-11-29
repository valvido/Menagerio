import { describe, expect, it } from 'vitest'
import type { Pending } from '../chat.ts'
import { createOutbox } from '../outbox.ts'

const message = (id: string, text: string): Pending => ({ id, text, state: 'sending', waitsFor: 1, repliesBefore: 0 })
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/** An outbox whose sends the test answers by hand, recording the ids sent. */
function setup() {
  const answers: { resolve(): void; reject(): void }[] = []
  const sent: string[] = []
  let delivered = 0
  const outbox = createOutbox({
    send: (m) => {
      sent.push(m.id)
      return new Promise<void>((resolve, reject) => answers.push({ resolve, reject: () => reject(new Error('unavailable')) }))
    },
  })
  outbox.onDelivered(() => void delivered++)
  return { outbox, answers, sent, delivered: () => delivered }
}

const states = (pending: readonly Pending[]) => pending.map((p) => [p.id, p.state])

describe('messages on their way', () => {
  it('a handled message still counts as on its way until the chat has loaded its answer, so the screen never says ready in between', async () => {
    const answers: (() => void)[] = []
    let loaded: () => void = () => {}
    const outbox = createOutbox({
      send: () => new Promise<void>((resolve) => answers.push(resolve)),
      afterSend: () => new Promise<void>((resolve) => (loaded = resolve)),
    })
    outbox.add(message('m1', 'The heating is off'))
    answers[0]()
    await settle()
    const handled = states(outbox.pending())
    loaded()
    await settle()
    expect({ handled, loaded: states(outbox.pending()) }).toEqual({ handled: [['m1', 'sending']], loaded: [['m1', 'sent']] })
  })

  it('a message is sent even when loading the chat afterwards fails', async () => {
    const outbox = createOutbox({ send: async () => {}, afterSend: () => Promise.reject(new Error('offline')) })
    outbox.add(message('m1', 'Hello'))
    await settle()
    expect(states(outbox.pending())).toEqual([['m1', 'sent']])
  })

  it('a message that fails after the guest left the chat still says not sent when they come back', async () => {
    const { outbox, answers } = setup()
    const stop = outbox.subscribe(() => {}) // the chat is open
    outbox.add(message('m1', 'The door won’t open'))
    stop() // the guest switches to Your stay
    answers[0].reject()
    await settle()
    expect(states(outbox.pending())).toEqual([['m1', 'failed']])
  })

  it('trying again sends the same message with the same id, and it is sent once it is delivered', async () => {
    const { outbox, answers, sent, delivered } = setup()
    outbox.add(message('m1', 'The door won’t open'))
    answers[0].reject()
    await settle()
    outbox.retry('m1')
    expect(states(outbox.pending())).toEqual([['m1', 'sending']])
    answers[1].resolve()
    await settle()
    expect({ states: states(outbox.pending()), sent, delivered: delivered() }).toEqual({
      states: [['m1', 'sent']],
      sent: ['m1', 'm1'],
      delivered: 1,
    })
  })

  it('tells the chat about every change, and nothing once it stopped listening', async () => {
    const { outbox, answers } = setup()
    let calls = 0
    const stop = outbox.subscribe(() => void calls++)
    outbox.add(message('m1', 'Hello'))
    const whileListening = calls
    stop()
    answers[0].resolve()
    await settle()
    expect({ whileListening, after: calls }).toEqual({ whileListening: 1, after: 1 })
  })
})
