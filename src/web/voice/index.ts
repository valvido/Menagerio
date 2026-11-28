// Voice: the guest talks to the agent out loud and hears it answer.
//
//   const listening = await voice.listen({ onPartial, onTurn, onSpeech })   // mic → Gradium speech to text, turn by turn
//   const listening = await voice.listen({ …, onQuiet }, { manual: true })  // the guest ends each turn: await listening.finish()
//   const speaking = voice.speak('The cleaner is on her way.')              // Gradium text to speech → speaker
//   speaking.stop()                                                         // the guest talked over it
//
// Each socket gets a single-use pass from GET /api/voice-token, so the key
// stays on the server. Without a key, a mic or a connection, listen() rejects
// with VoiceError and the screen offers typing instead.
import { supabase } from '../session'
import { createGradiumVoice } from './internal/gradium.ts'
import { VoiceError, type VoicePass } from './types.ts'

export { VoiceError } from './types.ts'
export type { Listening, ListenHandlers, ListenOptions, Speaking, Voice, VoiceErrorReason, VoicePass } from './types.ts'

/** A fresh pass from our server, for one Gradium socket. Throws VoiceError. */
async function getPass(): Promise<VoicePass> {
  const token = (await supabase.auth.getSession()).data.session?.access_token
  if (!token) throw new VoiceError('signed_out')
  let res: Response
  try {
    res = await fetch('/api/voice-token', { headers: { authorization: `Bearer ${token}` }, cache: 'no-store', signal: AbortSignal.timeout(10_000) })
  } catch {
    throw new VoiceError('unavailable')
  }
  if (res.ok) return (await res.json()) as VoicePass
  if (res.status === 401 || res.status === 403) throw new VoiceError('signed_out')
  // 429 (too many passes lately) and 503 voice_unavailable: unavailable for now, the guest may try again.
  const body = (await res.json().catch(() => ({}))) as { error?: string }
  throw new VoiceError(body.error === 'voice_off' ? 'off' : 'unavailable')
}

/** The guest's voice, through Gradium. */
export const voice = createGradiumVoice({ getPass })
