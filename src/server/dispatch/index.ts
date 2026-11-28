// Dispatch: texts and emails to colleagues. Casework queues them in the
// notifications table inside its own transaction (queueUrgentJobAlert); the
// worker sends them after the commit, with retries. The SMS seam has a real
// adapter (Vonage, when VONAGE_API_KEY and VONAGE_API_SECRET are set) and a
// fake outbox; email has only the fake outbox for now.
import type { Clock } from '../clock/index.ts'
import type { Pg } from '../postgres/index.ts'
import { toE164 } from './internal/on-call.ts'
import { fakeOutbox } from './internal/outbox.ts'
import { vonageSms } from './internal/vonage.ts'
import { runOnce, type DispatchRun } from './internal/worker.ts'

export { fakeOutbox, type FakeOutbox, type OutboxItem } from './internal/outbox.ts'
export { queueUrgentJobAlert, alertText, smsSafe, ALERT_MAX, type QueuedAlert } from './internal/queue.ts'
export { MAX_ATTEMPTS, retryDelayMs, SEND_TIMEOUT_MS, type DispatchRun } from './internal/worker.ts'
export { onCallOf, addressOf, officeClosed, toE164, type Member } from './internal/on-call.ts'

export type SmsSender = {
  name: string
  /** Sends one SMS to an E.164 number; answers the provider's message id when it gives one. Throws when it was not accepted. */
  send(message: { to: string; text: string }): Promise<string | void>
}

export type EmailSender = {
  name: string
  /** Sends one email. Throws when it was not accepted. */
  send(message: { to: string; subject: string; body: string }): Promise<void>
}

export type Dispatcher = {
  /** Sends what is due now; answers how many were sent, will be retried, or failed for good. */
  runOnce(): Promise<DispatchRun>
  /** Runs every `everyMs` until the returned stop is called. One run at a time. */
  start(everyMs?: number): () => void
}

export function createDispatcher(deps: {
  pg: Pg
  sms: SmsSender
  email: EmailSender
  clock: Clock
  demoSmsTo?: string | null
  /** How long one send may take (default 10 s). */
  sendTimeoutMs?: number
  onError?: (error: unknown) => void
}): Dispatcher {
  const once = () => runOnce(deps)
  return {
    runOnce: once,
    start(everyMs = 5_000) {
      let busy = false
      const timer = setInterval(() => {
        if (busy) return
        busy = true
        once()
          .catch((error) => deps.onError?.(error))
          .finally(() => {
            busy = false
          })
      }, everyMs)
      return () => clearInterval(timer)
    },
  }
}

/**
 * The SMS override and Vonage's keys from the environment, for every texting
 * module (dispatch here, the second factor at sign-in). Vonage may send real
 * SMS only when its keys are set and either DEMO_SMS_TO (E.164) catches every
 * SMS, or VONAGE_REAL_RECIPIENTS=true says the people directory's numbers are
 * real (they are fake in the data pack, and may belong to someone): `vonage`
 * is null otherwise. Throws when DEMO_SMS_TO is set but not a phone number.
 */
export function smsFromEnv(env: NodeJS.ProcessEnv = process.env) {
  const demoSmsTo = env.DEMO_SMS_TO ? toE164(env.DEMO_SMS_TO) : null
  if (env.DEMO_SMS_TO && !demoSmsTo) throw new Error('DEMO_SMS_TO must be a phone number in E.164, e.g. +491701234567')
  const live = Boolean(env.VONAGE_API_KEY && env.VONAGE_API_SECRET && (demoSmsTo || env.VONAGE_REAL_RECIPIENTS === 'true'))
  const vonage = live ? { apiKey: env.VONAGE_API_KEY!, apiSecret: env.VONAGE_API_SECRET!, from: env.VONAGE_SMS_FROM || 'Erio' } : null
  return { demoSmsTo, vonage }
}

/**
 * The senders and the SMS override from the environment: Vonage when
 * smsFromEnv allows real SMS, otherwise a fake outbox that logs what it would
 * send. Email always goes to the fake outbox.
 * Throws when DEMO_SMS_TO is set but not a phone number.
 */
export function dispatchFromEnv(env: NodeJS.ProcessEnv = process.env, log: (line: string) => void = console.log) {
  const outbox = fakeOutbox((line) => log(`dispatch (fake): ${line}`))
  const { demoSmsTo, vonage } = smsFromEnv(env)
  const sms = vonage ? vonageSms(vonage) : outbox.sms
  return { sms, email: outbox.email, demoSmsTo }
}
