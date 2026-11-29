// When has the guest finished speaking? Reads Gradium's speech to text
// messages and decides. Pure: no sockets, no timers (Gradium's `step`, one
// every 80 ms, is the clock).
//
// Gradium sends `text` as the guest speaks, and a `step` every 80 ms with the
// chance the guest stays silent over several horizons. Once that chance (the
// longest horizon) has stayed high for a few steps and something was said, we
// ask Gradium to `flush` the audio it holds; its `flushed` answer closes the
// turn with every word in it. Should `flushed` never come, the turn closes
// anyway after a while, so the guest is never left hanging.
//
// Manual mode (the guest's voice screen): silence never ends the turn. A
// longer silence after some words says `quiet` (the screen shows "tap when
// you're done"), and the turn ends when the guest taps: finish() asks for the
// flush, and the turn closes with what was said, even nothing.

export type SttMessage =
  | { type: 'ready' }
  | { type: 'text'; text: string }
  | { type: 'step' | 'vad'; vad: { horizon_s: number; inactivity_prob: number }[] }
  | { type: 'flushed'; flush_id: number }
  | { type: 'end_of_stream' }
  | { type: 'error'; message: string; code?: number }
  | { type: string }

export type TurnAction =
  /** The guest started a new turn: stop talking over them. */
  | { kind: 'speech' }
  /** What the guest said so far in this turn. */
  | { kind: 'partial'; text: string }
  /** Ask Gradium to process the audio it holds (send `{ type: 'flush', flush_id: id }`). */
  | { kind: 'flush'; id: number }
  /** The guest finished; this is what they said. */
  | { kind: 'turn'; text: string }
  /** Gradium ended the session. */
  | { kind: 'error'; message: string }
  /** Manual mode: the guest said something, then went quiet for a while. Once per silence. */
  | { kind: 'quiet' }

export type TurnSettings = {
  /** Silence chance above which a step counts as quiet. Default 0.5 (Gradium's starting point). */
  threshold: number
  /** Quiet steps in a row that end a turn. Default 3 (240 ms). */
  quietSteps: number
  /** Steps to wait for `flushed` before closing the turn anyway. Default 12 (about 1 s). */
  flushWaitSteps: number
  /** Manual mode: silence never ends the turn, finish() does. */
  manual: boolean
  /** Manual mode: quiet steps in a row, after some words, that say `quiet`. Default 10 (800 ms). */
  hintSteps: number
}

export const DEFAULT_TURN_SETTINGS: TurnSettings = { threshold: 0.5, quietSteps: 3, flushWaitSteps: 12, manual: false, hintSteps: 10 }

export function createTurnDetector(options: Partial<TurnSettings> = {}) {
  const settings = { ...DEFAULT_TURN_SETTINGS, ...options }
  let words: string[] = []
  let quiet = 0
  let nextFlushId = 1
  let flushing: { id: number; waited: number; asked: boolean } | null = null
  let hinted = false

  const said = () => words.join(' ').replace(/\s+/g, ' ').trim()
  const close = (): TurnAction[] => {
    const text = said()
    // A turn the guest ended by tapping closes even when nothing was heard: the screen is waiting for it.
    const asked = flushing?.asked ?? false
    words = []
    quiet = 0
    flushing = null
    hinted = false
    return text || asked ? [{ kind: 'turn', text }] : []
  }

  return {
    feed(message: SttMessage): TurnAction[] {
      switch (message.type) {
        case 'text': {
          const text = 'text' in message && typeof message.text === 'string' ? message.text.trim() : ''
          if (!text) return []
          const first = words.length === 0
          words.push(text)
          quiet = 0
          hinted = false
          return [...(first ? [{ kind: 'speech' } as const] : []), { kind: 'partial', text: said() }]
        }
        case 'step':
        case 'vad': {
          if (flushing) {
            flushing.waited++
            return flushing.waited >= settings.flushWaitSteps ? close() : []
          }
          const horizons = 'vad' in message && Array.isArray(message.vad) ? message.vad : []
          const longest = horizons[horizons.length - 1]
          quiet = longest && longest.inactivity_prob > settings.threshold ? quiet + 1 : 0
          if (settings.manual) {
            if (hinted || quiet < settings.hintSteps || words.length === 0) return []
            hinted = true
            return [{ kind: 'quiet' }]
          }
          if (quiet < settings.quietSteps || words.length === 0) return []
          flushing = { id: nextFlushId++, waited: 0, asked: false }
          return [{ kind: 'flush', id: flushing.id }]
        }
        case 'flushed':
          return flushing && 'flush_id' in message && message.flush_id === flushing.id ? close() : []
        case 'end_of_stream':
          return close()
        case 'error':
          return [...close(), { kind: 'error', message: 'message' in message && typeof message.message === 'string' ? message.message : 'error' }]
        default:
          return []
      }
    },
    /**
     * The guest says they are done: flush what Gradium holds, then the turn closes (see `flushed`).
     * `behind`: frames sent that Gradium has not answered with a step yet (audio held while the
     * connection opened is sent in one go). Their steps come first and do not count as waiting.
     */
    finish(behind = 0): TurnAction[] {
      if (flushing) {
        flushing.asked = true
        return []
      }
      flushing = { id: nextFlushId++, waited: -Math.max(0, behind), asked: true }
      return [{ kind: 'flush', id: flushing.id }]
    },
    /** Closes the turn now with what was heard so far, e.g. when Gradium stopped answering. */
    close,
  }
}
