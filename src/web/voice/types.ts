// The voice module's interface, shared by the Gradium adapter and the fake.

/** What GET /api/voice-token hands out: a single-use pass for one Gradium socket. */
export type VoicePass = { token: string; expiresAt: string; sttUrl: string; ttsUrl: string; voiceId: string }

/**
 * Why voice can't be used.
 * no_mic: the guest did not allow the microphone, or has none.
 * off: voice is not set up on this server (no key).
 * unavailable: Gradium could not be reached, or the session broke.
 * signed_out: no guest session.
 */
export type VoiceErrorReason = 'no_mic' | 'off' | 'unavailable' | 'signed_out'

export class VoiceError extends Error {
  readonly reason: VoiceErrorReason
  constructor(reason: VoiceErrorReason) {
    super(reason)
    this.name = 'VoiceError'
    this.reason = reason
  }
}

export type ListenHandlers = {
  /** What the guest said so far in this turn. */
  onPartial(text: string): void
  /** The guest finished a turn; this is what they said. */
  onTurn(text: string): void
  /** The guest started speaking: stop talking over them. */
  onSpeech?(): void
  /** Listening ended without stop(), e.g. the connection dropped. */
  onLost?(reason: VoiceErrorReason): void
  /** Manual turns: the guest said something and has gone quiet for a while (they may be done). */
  onQuiet?(): void
}

export type ListenOptions = {
  /** The guest ends each turn themselves (finish()); silence only says onQuiet. Default: silence ends the turn. */
  manual?: boolean
  /**
   * A call with many turns: the mic stays open after stop(), so the next listen() hears the guest at once
   * (their words are held while its connection opens). Call rest() when the call is over. Default: stop() closes the mic.
   */
  warm?: boolean
}

export type Listening = {
  stop(): void
  /** Ends the turn now: resolves with everything the guest said in it (possibly ''). onTurn is not called for it. */
  finish(): Promise<string>
}

/**
 * A reply being spoken. `heard` resolves when its first sound plays (never, if
 * none does). `done` settles when it has finished or was stopped; rejects with
 * VoiceError when it can't be spoken.
 */
export type Speaking = { heard: Promise<void>; done: Promise<void>; stop(): void }

export type Voice = {
  /** Wakes the speaker. Call it from the tap that opens the voice screen, so the browser lets replies play. */
  prepare(): void
  /** Opens the mic and transcribes, turn by turn, until stop(). Rejects with VoiceError. */
  listen(handlers: ListenHandlers, options?: ListenOptions): Promise<Listening>
  /** Speaks `text`. stop() cuts it off (when the guest talks over it). */
  speak(text: string): Speaking
  /** Closes the mic a `warm` listen() left open. Call it when the guest leaves the call or turns to typing. */
  rest?(): void
  /** Live 0..1 audio energy (mic RMS when listening, speaker RMS when speaking) for the orb. */
  level?(): number
}
