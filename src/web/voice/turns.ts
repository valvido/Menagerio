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

export type TurnSettings = {
  /** Silence chance above which a step counts as quiet. Default 0.5 (Gradium's starting point). */
  threshold: number
  /** Quiet steps in a row that end a turn. Default 3 (240 ms). */
  quietSteps: number
  /** Steps to wait for `flushed` before closing the turn anyway. Default 12 (about 1 s). */
  flushWaitSteps: number
}

export const DEFAULT_TURN_SETTINGS: TurnSettings = { threshold: 0.5, quietSteps: 3, flushWaitSteps: 12 }

export function createTurnDetector(settings: TurnSettings = DEFAULT_TURN_SETTINGS) {
  let words: string[] = []
  let quiet = 0
  let nextFlushId = 1
  let flushing: { id: number; waited: number } | null = null

  const said = () => words.join(' ').replace(/\s+/g, ' ').trim()
  const close = (): TurnAction[] => {
    const text = said()
    words = []
    quiet = 0
    flushing = null
    return text ? [{ kind: 'turn', text }] : []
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
          if (quiet < settings.quietSteps || words.length === 0) return []
          flushing = { id: nextFlushId++, waited: 0 }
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
  }
}
