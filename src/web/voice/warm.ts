// The one thing kept open between the guest's turns (their microphone), so a
// turn starts at once. It opens on first use, is shared by everyone who asks
// while it opens, and rest() closes it: also one that is still opening, so
// nothing stays open after the guest left. Pure apart from what it is handed.
import { VoiceError } from './types.ts'

export function createWarm<T>(deps: {
  open: () => Promise<T>
  close: (thing: T) => void
  /** Whether an open one can still be used (a mic's tracks can end on their own). */
  alive: (thing: T) => boolean
}) {
  let held: T | null = null
  let opening: Promise<T> | null = null

  return {
    /** The open one, if it can be used now. */
    current: (): T | null => (held !== null && deps.alive(held) ? held : null),
    /**
     * The open one, or a new one (one at a time, however many ask). Rejects as
     * `open` does, and with VoiceError unavailable when rest() came while it opened.
     */
    take(): Promise<T> {
      if (held !== null && deps.alive(held)) return Promise.resolve(held)
      if (held !== null) {
        deps.close(held)
        held = null
      }
      if (!opening) {
        const mine: Promise<T> = deps
          .open()
          .then((thing) => {
            // rest() was called meanwhile: nobody wants this one any more.
            if (opening !== mine) {
              deps.close(thing)
              throw new VoiceError('unavailable')
            }
            held = thing
            return thing
          })
          .finally(() => {
            if (opening === mine) opening = null
          })
        opening = mine
      }
      return opening
    },
    /** Closes it, and one that is still opening as soon as it has opened. */
    rest() {
      opening = null
      if (held !== null) deps.close(held)
      held = null
    },
  }
}
