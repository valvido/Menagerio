// A fake voice for tests: what the guest "says" is typed by the test, and
// what the agent speaks is recorded instead of played. Only test files import it.
import { VoiceError, type ListenHandlers, type Voice, type VoiceErrorReason } from './types.ts'

export type FakeVoice = Voice & {
  /** The guest says `text`: a partial, then (unless the guest ends turns themselves) the finished turn. Does nothing while not listening. */
  say(text: string): void
  /** The guest goes quiet after speaking (manual turns). */
  goQuiet(): void
  /** The guest starts talking, e.g. over the agent. */
  startTalking(): void
  /** Everything spoken so far, in order. */
  readonly spoken: string[]
  /** Whether the mic is open now. */
  listening(): boolean
  /** Finishes the reply being spoken. */
  finishSpeaking(): void
}

/** `refuse`: listen() rejects with this reason, as without a mic or a key. */
export function fakeVoice(options: { refuse?: VoiceErrorReason; refuseSpeech?: boolean } = {}): FakeVoice {
  let handlers: ListenHandlers | null = null
  let manual = false
  let heard: string[] = []
  const spoken: string[] = []
  let current: { finish(): void } | null = null

  return {
    spoken,
    prepare() {},
    rest() {},
    level: () => 0,
    async listen(h, o) {
      if (options.refuse) throw new VoiceError(options.refuse)
      handlers = h
      manual = o?.manual ?? false
      heard = []
      return {
        stop: () => {
          if (handlers === h) handlers = null
        },
        finish: async () => {
          const text = handlers === h ? heard.join(' ') : ''
          heard = []
          return text
        },
      }
    },
    speak(text) {
      if (options.refuseSpeech) return { heard: new Promise<void>(() => {}), done: Promise.reject(new VoiceError('unavailable')), stop: () => {} }
      spoken.push(text)
      let finish = () => {}
      const done = new Promise<void>((resolve) => (finish = resolve))
      const speaking = {
        finish: () => {
          if (current === speaking) current = null
          finish()
        },
      }
      current = speaking
      // The fake is heard at once: no pass, no socket.
      return { heard: Promise.resolve(), done, stop: speaking.finish }
    },
    say(text) {
      if (!handlers) return
      handlers.onSpeech?.()
      if (!manual) {
        handlers.onPartial(text)
        return handlers.onTurn(text)
      }
      heard.push(text)
      handlers.onPartial(heard.join(' '))
    },
    goQuiet() {
      handlers?.onQuiet?.()
    },
    startTalking() {
      handlers?.onSpeech?.()
    },
    listening: () => handlers !== null,
    finishSpeaking: () => current?.finish(),
  }
}
