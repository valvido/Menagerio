// Gradium's browser token is single-use and lives only a few seconds. A pass
// is fetched up front, so a server without voice (or a signed-out guest) is
// told before the microphone is asked for; but the guest may take longer than
// that to allow the microphone, so the socket gets a new pass unless the first
// one is still fresh. Pure apart from the getPass it is handed.
import type { VoicePass } from './types.ts'

/** How old a pass may be when its socket opens. Well under Gradium's ~4 s. */
export const PASS_FRESH_MS = 1500

export function createPassKeeper(getPass: () => Promise<VoicePass>, now: () => number = () => Date.now()) {
  let held: { pass: VoicePass; at: number } | null = null
  return {
    /** Fetches a pass now; rejects as getPass does (voice off, signed out, unavailable). */
    async check(): Promise<void> {
      held = { pass: await getPass(), at: now() }
    },
    /** A pass for a socket that opens now: the checked one while fresh, otherwise a new one. Each pass is handed out once. */
    async take(): Promise<VoicePass> {
      const h = held
      held = null
      return h && now() - h.at <= PASS_FRESH_MS ? h.pass : getPass()
    },
  }
}
