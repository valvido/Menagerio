import type { EmailSender, SmsSender } from '../index.ts'

export type OutboxItem = { channel: 'sms'; to: string; text: string } | { channel: 'email'; to: string; subject: string; body: string }

export type FakeOutbox = {
  sms: SmsSender
  email: EmailSender
  /** Everything sent, oldest first. */
  sent: OutboxItem[]
  /** The next `times` sends fail with `message`. */
  failNext(times: number, message?: string): void
}

/**
 * An outbox that keeps what it sends in memory (and logs it, when `log` is
 * given): for tests, for a demo without Vonage keys, and for email until a
 * real email adapter exists.
 */
export function fakeOutbox(log?: (line: string) => void): FakeOutbox {
  const sent: OutboxItem[] = []
  let failures: { times: number; message: string } = { times: 0, message: '' }
  const deliver = (item: OutboxItem) => {
    if (failures.times > 0) {
      failures = { ...failures, times: failures.times - 1 }
      throw new Error(failures.message)
    }
    sent.push(item)
    log?.(item.channel === 'sms' ? `sms to ${item.to}: ${item.text}` : `email to ${item.to}: ${item.subject}`)
  }
  return {
    sent,
    failNext(times, message = 'outbox refused') {
      failures = { times, message }
    },
    sms: { name: 'fake-sms', send: async ({ to, text }) => deliver({ channel: 'sms', to, text }) },
    email: { name: 'fake-email', send: async ({ to, subject, body }) => deliver({ channel: 'email', to, subject, body }) },
  }
}
