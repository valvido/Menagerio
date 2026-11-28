import type { CodeSender } from '../index.ts'

/** The code the fake accepts: for local dev, the demo and the tests. */
export const FAKE_CODE = '123456'

export type FakeCodes = CodeSender & {
  /** Where each code went, oldest first (null: a colleague without a number). */
  sentTo: (string | null)[]
}

/**
 * Sends nothing: logs where the code would go and accepts FAKE_CODE for any
 * request. Expiry and attempts are the second-factor module's rules, so they
 * hold with the fake too. `needsPhone` makes it refuse colleagues without a
 * number, as Vonage does.
 */
export function fakeCodes(options: { log?: (line: string) => void; needsPhone?: boolean } = {}): FakeCodes {
  const sentTo: (string | null)[] = []
  return {
    name: 'fake-codes',
    needsPhone: options.needsPhone ?? false,
    sentTo,
    async start(to) {
      sentTo.push(to)
      options.log?.(`code ${FAKE_CODE} for ${to ?? 'a colleague without a phone number'}`)
      return { requestId: `fake-${sentTo.length}`, devCode: FAKE_CODE }
    },
    async check(_requestId, code) {
      return code === FAKE_CODE ? 'ok' : 'wrong'
    },
    async cancel() {},
  }
}
