// The real voice adapter: exchanges the API key for Gradium's short-lived,
// single-use browser token (GET /api-keys/token, header x-api-key).
// Docs: https://docs.gradium.ai/guides/browser-websockets
import type { Voice, VoicePassResult } from '../index.ts'

export const GRADIUM_API_URL = 'https://api.gradium.ai/api'
/** A warm, calm voice from Gradium's library (the one their docs use). */
export const DEFAULT_VOICE_ID = 'Bla6SbVMczYnOhfK'
const TIMEOUT_MS = 5000

type Deps = {
  apiKey: string
  /** Default https://api.gradium.ai/api. */
  apiUrl?: string
  voiceId?: string
  fetch: (url: string, init: RequestInit) => Promise<Response>
}

export function gradiumVoice(deps: Deps): Voice {
  const apiUrl = (deps.apiUrl ?? GRADIUM_API_URL).replace(/\/+$/, '')
  const wsUrl = apiUrl.replace(/^http/, 'ws')
  const voiceId = deps.voiceId ?? DEFAULT_VOICE_ID

  return {
    name: 'gradium',
    async pass(): Promise<VoicePassResult> {
      try {
        const res = await deps.fetch(`${apiUrl}/api-keys/token`, {
          headers: { 'x-api-key': deps.apiKey },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        })
        if (!res.ok) return { ok: false, reason: 'unavailable' }
        const body = (await res.json()) as { token?: unknown; expires_at?: unknown }
        if (typeof body.token !== 'string' || !body.token) return { ok: false, reason: 'unavailable' }
        return {
          ok: true,
          pass: {
            token: body.token,
            expiresAt: typeof body.expires_at === 'string' ? body.expires_at : '',
            sttUrl: `${wsUrl}/speech/asr`,
            ttsUrl: `${wsUrl}/speech/tts`,
            voiceId,
          },
        }
      } catch {
        // Network error, timeout or a body that is not JSON.
        return { ok: false, reason: 'unavailable' }
      }
    },
  }
}
