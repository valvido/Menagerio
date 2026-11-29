// Voice: the guest talks to the agent out loud and hears it answer.
//
//   const listening = await voice.listen({ onPartial, onTurn, onSpeech })   // mic → Gradium speech to text, turn by turn
//   const listening = await voice.listen({ …, onQuiet }, { manual: true })  // the guest ends each turn: await listening.finish()
//   const speaking = voice.speak('The cleaner is on her way.')              // Gradium text to speech → speaker
//   voice.listen(handlers, { manual: true, warm: true })                    // a call: the mic stays open between turns, until voice.rest()
//   speaking.stop()                                                         // the guest talked over it
//
// Each socket gets a single-use pass from GET /api/voice-token, so the key
// stays on the server. Unregistered guests in "Can't get in?" get a rate-limited
// pass via an anonymous Supabase session. Without a key, a mic or a connection,
// listen() rejects with VoiceError and the screen offers typing instead.
import { supabase } from '../session'
import { createGradiumVoice } from './internal/gradium.ts'
import { VoiceError, type VoicePass } from './types.ts'

export { VoiceError } from './types.ts'
export type { Listening, ListenHandlers, ListenOptions, Speaking, Voice, VoiceErrorReason, VoicePass } from './types.ts'

async function currentToken(): Promise<{ token: string; isAnonymous: boolean }> {
  try {
    const existing = (await supabase.auth.getSession()).data.session
    if (existing?.access_token) return { token: existing.access_token, isAnonymous: Boolean(existing.user?.is_anonymous) }
    const { data, error } = await supabase.auth.signInAnonymously()
    if (error || !data.session?.access_token) throw new VoiceError('signed_out')
    return { token: data.session.access_token, isAnonymous: true }
  } catch (e) {
    if (e instanceof VoiceError) throw e
    throw new VoiceError('unavailable')
  }
}

async function fetchPass(token: string): Promise<Response> {
  try {
    return await fetch('/api/voice-token', { headers: { authorization: `Bearer ${token}` }, cache: 'no-store', signal: AbortSignal.timeout(10_000) })
  } catch {
    throw new VoiceError('unavailable')
  }
}

/** A fresh pass from our server, for one Gradium socket. Throws VoiceError. */
async function getPass(): Promise<VoicePass> {
  let auth = await currentToken()
  let res = await fetchPass(auth.token)
  // A stale anonymous session (e.g. after a DB reset) gets one fresh anonymous session retry.
  if (res.status === 401 && auth.isAnonymous) {
    await supabase.auth.signOut({ scope: 'local' })
    auth = await currentToken()
    res = await fetchPass(auth.token)
  }
  if (res.ok) return (await res.json()) as VoicePass
  if (res.status === 401 || res.status === 403) throw new VoiceError('signed_out')
  // 429 (too many passes lately) and 503 voice_unavailable: unavailable for now, the guest may try again.
  const body = (await res.json().catch(() => ({}))) as { error?: string }
  throw new VoiceError(body.error === 'voice_off' ? 'off' : 'unavailable')
}

/** The guest's voice, through Gradium. */
export const voice = createGradiumVoice({ getPass })
