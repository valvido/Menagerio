import { Vonage } from '@vonage/server-sdk'
import type { SmsSender } from '../index.ts'

/** SMS through Vonage. Throws when Vonage refuses the message (bad number, no credit…). */
export function vonageSms(input: { apiKey: string; apiSecret: string; from: string }): SmsSender {
  const vonage = new Vonage({ apiKey: input.apiKey, apiSecret: input.apiSecret }, { timeout: 10_000 })
  return {
    name: 'vonage',
    async send({ to, text }) {
      // Vonage takes the number without the leading +; it throws when every part failed.
      const res = await vonage.sms.send({ to: to.replace(/^\+/, ''), from: input.from, text })
      const bad = (res.messages as { status?: unknown; errorText?: string }[]).find((m) => String(m.status) !== '0')
      if (bad) throw new Error(`vonage status ${String(bad.status)}: ${bad.errorText ?? 'unknown error'}`)
      return (res.messages[0] as { messageId?: string } | undefined)?.messageId
    },
  }
}
