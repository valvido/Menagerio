// The colleague's mic on a call, switched on and off. Opening it takes a
// moment (a pass, the browser's mic prompt, a socket), and the colleague may
// switch it off, end the call or leave the screen meanwhile: the last switch
// wins. A mic that finishes opening after it was switched off is closed at
// once, and switching on again while it opens never opens a second one. Pure:
// no React; the voice is handed in.
import type { Listening, ListenHandlers, Voice } from '../../../voice'

/** opening: on its way; the screen shows it as on, so the next press switches it off. */
export type MicState = 'off' | 'opening' | 'on' | 'unavailable'

export type MicSwitch = {
  on(): void
  off(): void
  /** Off when on or opening, else on. */
  toggle(): void
  state(): MicState
}

export function createMicSwitch(voice: Pick<Voice, 'listen'>, handlers: ListenHandlers, onState: (state: MicState) => void): MicSwitch {
  let listening: Listening | null = null
  // Bumped by every switch: only the newest one may open the mic or report what it heard.
  let attempt = 0
  let state: MicState = 'off'
  const set = (next: MicState) => {
    if (next === state) return
    state = next
    onState(next)
  }

  const off = () => {
    attempt++
    listening?.stop()
    listening = null
    if (state !== 'unavailable') set('off')
  }

  const on = () => {
    if (state === 'on' || state === 'opening') return
    const mine = ++attempt
    const current = () => mine === attempt
    set('opening')
    voice
      .listen({
        onPartial: (text) => current() && handlers.onPartial(text),
        onTurn: (text) => current() && handlers.onTurn(text),
        onSpeech: () => current() && handlers.onSpeech?.(),
        onQuiet: () => current() && handlers.onQuiet?.(),
        onLost: (reason) => {
          if (!current()) return
          off()
          handlers.onLost?.(reason)
        },
      })
      .then(
        (opened) => {
          if (!current()) return opened.stop()
          listening = opened
          set('on')
        },
        () => {
          if (current()) set('unavailable')
        },
      )
  }

  return { on, off, toggle: () => (state === 'on' || state === 'opening' ? off() : on()), state: () => state }
}
