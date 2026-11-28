// The email seam for the building management: Resend when its key is set,
// else the fake outbox (dispatch), which logs what it would send.
import { fakeOutbox, type EmailSender } from '../../dispatch/index.ts'

/** Email through Resend's HTTP API, as plain text. Throws when Resend does not accept it. */
export function resendEmail(input: { apiKey: string; from: string; fetch?: typeof fetch }): EmailSender {
  const send = input.fetch ?? fetch
  return {
    name: 'resend',
    async send({ to, subject, body }) {
      const res = await send('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${input.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: input.from, to: [to], subject, text: body }),
        signal: AbortSignal.timeout(10_000),
      })
      if (!res.ok) throw new Error(`resend ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`)
    },
  }
}

/** Every email goes to `to` instead, with the real address in the subject: the data pack's addresses are made up. */
export function redirected(sender: EmailSender, to: string): EmailSender {
  return { name: `${sender.name} (to DEMO_EMAIL_TO)`, send: (m) => sender.send({ ...m, to, subject: `(for ${m.to}) ${m.subject}` }) }
}

/**
 * The sender from the environment. Resend sends real email only when
 * RESEND_API_KEY and EMAIL_FROM are set and either DEMO_EMAIL_TO catches every
 * email, or EMAIL_REAL_RECIPIENTS=true says the building contacts are real.
 * `fake`: the fake outbox is in use, so nobody receives the reply link and the
 * sender may see it (a demo plays the building management itself).
 */
export function buildingEmailFromEnv(env: NodeJS.ProcessEnv, log: (line: string) => void = console.log): { sender: EmailSender; fake: boolean } {
  const demoTo = env.DEMO_EMAIL_TO && /^[^\s@]+@[^\s@]+$/.test(env.DEMO_EMAIL_TO) ? env.DEMO_EMAIL_TO : null
  const live = Boolean(env.RESEND_API_KEY && env.EMAIL_FROM && (demoTo || env.EMAIL_REAL_RECIPIENTS === 'true'))
  if (!live) return { sender: fakeOutbox((line) => log(`building email (fake): ${line}`)).email, fake: true }
  const resend = resendEmail({ apiKey: env.RESEND_API_KEY!, from: env.EMAIL_FROM! })
  return { sender: demoTo ? redirected(resend, demoTo) : resend, fake: false }
}
