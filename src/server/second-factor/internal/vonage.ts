import { Vonage } from '@vonage/server-sdk'
import type { CodeSender } from '../index.ts'

/**
 * Codes by SMS through Vonage Verify v2: Vonage makes the code, sends it and
 * checks it. Authenticates with the API key and secret (Basic), the same keys
 * as dispatch's SMS; the SDK's Verify v2 client defaults to an application
 * JWT, which this project has no key for.
 */
export function vonageVerify(input: { apiKey: string; apiSecret: string; brand: string }): CodeSender {
  const verify = new Vonage({ apiKey: input.apiKey, apiSecret: input.apiSecret }, { timeout: 10_000 }).verify2
  ;(verify as unknown as { authType: string }).authType = 'basic'
  return {
    name: 'vonage-verify',
    needsPhone: true,
    async start(to) {
      if (!to) throw new Error('vonage verify needs a phone number')
      const res = await verify.newRequest({
        brand: input.brand,
        codeLength: 6,
        channelTimeout: 300,
        // Vonage takes the number without the leading +.
        workflow: [{ channel: 'sms', to: to.replace(/^\+/, '') }],
      } as never)
      return { requestId: res.requestId }
    },
    async check(requestId, code) {
      try {
        const status = await verify.checkCode(requestId, code)
        return status === 'completed' ? 'ok' : 'wrong'
      } catch (error) {
        // 400: wrong code. 404 and 410: the request is over (expired, or Vonage's own attempt limit).
        const status = (error as { response?: { status?: number } }).response?.status
        if (status === 400) return 'wrong'
        if (status === 404 || status === 410) return 'expired'
        throw error
      }
    },
    async cancel(requestId) {
      await verify.cancel(requestId)
    },
  }
}
