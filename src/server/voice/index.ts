// The voice seam: hands a signed-in guest's browser what it needs to talk to
// Gradium (speech to text, text to speech) without the API key ever leaving
// the server. The browser opens Gradium's WebSockets itself with a
// single-use token; see src/web/voice for the other half.
import { gradiumVoice } from './internal/gradium.ts'

export { gradiumVoice } from './internal/gradium.ts'

/**
 * One voice session's pass to Gradium. The token is single-use: it is
 * consumed when a WebSocket opens with it, so every socket needs a new one.
 */
export type VoicePass = {
  token: string
  /** When the token expires, if unused (ISO time). Gradium sets it: a short while. */
  expiresAt: string
  /** Speech to text: wss://…/speech/asr. Append ?token=… */
  sttUrl: string
  /** Text to speech: wss://…/speech/tts. Append ?token=… */
  ttsUrl: string
  /** The Gradium voice the agent speaks with. */
  voiceId: string
}

/**
 * pass: a fresh pass. off: voice is not set up here (no key), the guest types
 * instead. unavailable: Gradium could not be reached or refused the key.
 */
export type VoicePassResult = { ok: true; pass: VoicePass } | { ok: false; reason: 'off' | 'unavailable' }

export type Voice = {
  /** Which adapter runs: 'gradium', or 'off' without a key. */
  readonly name: string
  /** A fresh single-use pass for one WebSocket. Never throws. */
  pass(): Promise<VoicePassResult>
}

/** Voice switched off: every pass is refused, and the guest app falls back to typing. Used without a key, in tests and e2e. */
export const voiceOff: Voice = { name: 'off', pass: async () => ({ ok: false, reason: 'off' }) }

/** A voice that hands out the given pass, for tests of the routes. */
export const fixedVoice = (pass: VoicePass): Voice => ({ name: 'fixed', pass: async () => ({ ok: true, pass }) })

/**
 * The voice adapter for this environment: Gradium with GRADIUM_API_KEY,
 * otherwise off. GRADIUM_VOICE_ID picks the voice; GRADIUM_API_URL the region
 * (default https://api.gradium.ai/api).
 */
export function createVoice(env: NodeJS.ProcessEnv = process.env): Voice {
  if (!env.GRADIUM_API_KEY) return voiceOff
  return gradiumVoice({
    apiKey: env.GRADIUM_API_KEY,
    apiUrl: env.GRADIUM_API_URL || undefined,
    voiceId: env.GRADIUM_VOICE_ID || undefined,
    fetch: (url, init) => fetch(url, init),
  })
}
