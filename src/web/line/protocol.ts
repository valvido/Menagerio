// How the two browsers on a call find each other, as a pure step function:
// what each side does with what it hears in the room. No WebRTC, no network;
// openLine (index.ts) feeds it what happens and carries out what it says.
//
//   either side joins ──▶ says "ready"
//   colleague hears the guest's ready ──▶ makes an offer (a new session)
//   guest hears the colleague's ready ──▶ says ready again (so the colleague offers)
//   guest hears an offer ──▶ answers it; the session is that offer's
//   ice for another session ──▶ ignored (it belongs to a connection already replaced)
//   the connection failed ──▶ colleague offers again; guest asks for a new offer
//   the other side says bye ──▶ back to waiting
//
// The colleague always offers, so the two never offer at the same time.

export type LineRole = 'colleague' | 'guest'
export type VoiceMode = 'direct' | 'relayed'

/** What one browser says to the other in the room. */
export type Signal =
  | { from: LineRole; type: 'ready' }
  | { from: LineRole; type: 'offer'; session: string; sdp: string }
  | { from: LineRole; type: 'answer'; session: string; sdp: string }
  | { from: LineRole; type: 'ice'; session: string; candidate: unknown }
  | { from: LineRole; type: 'bye' }
  /** The colleague switched the call, so the guest's screen follows at once. */
  | { from: LineRole; type: 'mode'; mode: VoiceMode }

export type ProtocolState = { role: LineRole; session: string | null }

export type ProtocolInput = { type: 'joined' } | { type: 'heard'; signal: Signal } | { type: 'failed' }

export type ProtocolAction =
  | { do: 'send'; signal: Signal }
  /** Colleague: start a new connection and send an offer for it. */
  | { do: 'offer'; session: string }
  /** Guest: start a new connection from this offer and send the answer. */
  | { do: 'accept'; session: string; sdp: string }
  /** Colleague: the guest answered the current offer. */
  | { do: 'answered'; sdp: string }
  | { do: 'ice'; candidate: unknown }
  /** Drop the connection: the other side left. */
  | { do: 'hangUp' }
  | { do: 'mode'; mode: VoiceMode }

export const initialProtocol = (role: LineRole): ProtocolState => ({ role, session: null })

/** What to do next. `newSession` names a fresh connection (only called when one starts). */
export function protocolStep(state: ProtocolState, input: ProtocolInput, newSession: () => string): { state: ProtocolState; actions: ProtocolAction[] } {
  const { role } = state
  const ready = { do: 'send', signal: { from: role, type: 'ready' } } as const
  const offer = () => {
    const session = newSession()
    return { state: { ...state, session }, actions: [{ do: 'offer', session } as const] }
  }
  const none = { state, actions: [] }

  if (input.type === 'joined') return { state, actions: [ready] }
  if (input.type === 'failed') return role === 'colleague' ? offer() : { state: { ...state, session: null }, actions: [ready] }

  const signal = input.signal
  // A browser hears only the other side; its own words (another tab of the same person) are not for it.
  if (signal.from === role) return none
  switch (signal.type) {
    case 'ready':
      return role === 'colleague' ? offer() : { state, actions: [ready] }
    case 'offer':
      return role === 'guest' ? { state: { ...state, session: signal.session }, actions: [{ do: 'accept', session: signal.session, sdp: signal.sdp }] } : none
    case 'answer':
      return role === 'colleague' && signal.session === state.session ? { state, actions: [{ do: 'answered', sdp: signal.sdp }] } : none
    case 'ice':
      return signal.session === state.session ? { state, actions: [{ do: 'ice', candidate: signal.candidate }] } : none
    case 'bye':
      return { state: { ...state, session: null }, actions: [{ do: 'hangUp' }] }
    case 'mode':
      return role === 'guest' ? { state, actions: [{ do: 'mode', mode: signal.mode }] } : none
  }
}
