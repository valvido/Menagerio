// A fake voice for tests: what the guest "says" is typed by the test, and
// what the agent speaks is recorded instead of played. Only test files import it.
import { VoiceError, type ListenHandlers, type Voice, type VoiceErrorReason } from './types.ts'

export type FakeVoice = Voice & {
  /** The guest says `text`: a partial, then the finished turn. Does nothing while not listening. */
  say(text: string): void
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
  const spoken: string[] = []
  let current: { finish(): void } | null = null

  return {
    spoken,
    prepare() {},
    async listen(h) {
      if (options.refuse) throw new VoiceError(options.refuse)
      handlers = h
      return {
        stop: () => {
          if (handlers === h) handlers = null
        },
      }
    },
    speak(text) {
      if (options.refuseSpeech) return { done: Promise.reject(new VoiceError('unavailable')), stop: () => {} }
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
      return { done, stop: speaking.finish }
    },
    say(text) {
      if (!handlers) return
      handlers.onSpeech?.()
      handlers.onPartial(text)
      handlers.onTurn(text)
    },
    startTalking() {
      handlers?.onSpeech?.()
    },
    listening: () => handlers !== null,
    finishSpeaking: () => current?.finish(),
  }
}
