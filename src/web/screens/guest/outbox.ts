// The guest's messages on their way to casework. It lives as long as the guest
// app, not the Chat tab, so a message sent just before switching tabs still
// shows as sending, or as "Not sent. Try again", when the guest comes back.
// No React: StayScreen holds one and the chat reads it.
import type { Pending } from './chat.ts'

export type Outbox = {
  /** The messages on their way; a new array after every change, the same one otherwise. */
  pending(): readonly Pending[]
  /** Calls `listener` after every change. Returns the function that stops it. */
  subscribe(listener: () => void): () => void
  /** Adds a message and sends it. */
  add(message: Pending): void
  /** Sends a message again, with the same id, so casework handles it once. */
  retry(id: string): void
  /** Calls `listener` each time a message was delivered, e.g. to load the chat once more. Returns the function that stops it. */
  onDelivered(listener: () => void): () => void
}

export function createOutbox(deps: {
  /** Sends one message; rejects when it was not delivered. */
  send: (message: Pending) => Promise<unknown>
  /**
   * Runs once a message was handled, before it counts as sent: e.g. loading the chat, so the
   * answer is there when the screen stops waiting for it. A failure here does not fail the message.
   */
  afterSend?: () => Promise<unknown>
}): Outbox {
  let pending: readonly Pending[] = []
  const listeners = new Set<() => void>()
  const delivered = new Set<() => void>()

  const update = (id: string, state: Pending['state']) => {
    pending = pending.map((p) => (p.id === id ? { ...p, state } : p))
    for (const listener of listeners) listener()
  }

  const deliver = (message: Pending) => {
    update(message.id, 'sending')
    deps.send(message).then(
      async () => {
        await deps.afterSend?.().catch(() => {})
        update(message.id, 'sent')
        for (const listener of delivered) listener()
      },
      () => update(message.id, 'failed'),
    )
  }

  return {
    pending: () => pending,
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    add(message) {
      pending = [...pending, message]
      deliver(message)
    },
    retry(id) {
      const message = pending.find((p) => p.id === id)
      if (message) deliver(message)
    },
    onDelivered(listener) {
      delivered.add(listener)
      return () => void delivered.delete(listener)
    },
  }
}
