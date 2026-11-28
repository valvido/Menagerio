// A voice call with the agent, as a state machine: what the orb shows, which
// replies get spoken, and when the guest falls back to typing. Pure: no React,
// no audio. VoiceScreen feeds it what happens and acts on what it says.
//
//   listen ──turn──▶ think (the outbox sends guest.said, channel voice)
//     ▲                 │ the reply arrives through live
//     └──spoken─── speak ◀┘      the guest talks over it: back to listen
import type { MessageRow } from './chat.ts'

/** Why the call fell back to typing. no_mic: the mic was refused. off: no voice on this server. unavailable: Gradium broke. chosen: the guest chose to type. */
export type FallbackReason = 'no_mic' | 'off' | 'unavailable' | 'signed_out' | 'chosen'

export type Reply = { id: string; text: string }

export type CallState = {
  /** starting: opening the mic. voice: listening. typed: the guest types instead. */
  mode: 'starting' | 'voice' | 'typed'
  fallback: FallbackReason | null
  /** The guest muted the mic; the call goes on. */
  muted: boolean
  /** Replies are spoken out loud. False once speaking failed or voice is off. */
  canSpeak: boolean
  /** What the guest is saying in the current turn, as heard so far. */
  heard: string
  /** Ids of the replies already in the conversation (spoken or not). Null until the conversation first loaded. */
  known: readonly string[] | null
  /** Replies waiting to be spoken, oldest first. */
  queue: readonly Reply[]
  /** The reply being spoken now. */
  speaking: Reply | null
}

export type CallEvent =
  | { type: 'listening' }
  | { type: 'fellBack'; reason: Exclude<FallbackReason, 'chosen'> }
  | { type: 'typeInstead' }
  | { type: 'talkInstead' }
  | { type: 'muted'; muted: boolean }
  | { type: 'partial'; text: string }
  /** The guest finished a turn (by voice or typed); it is on its way. */
  | { type: 'turn' }
  /** The guest started talking: stop speaking over them. */
  | { type: 'guestTalked' }
  /** The conversation as it is now. */
  | { type: 'messages'; rows: readonly MessageRow[]; loading: boolean }
  /** The reply being spoken has finished. */
  | { type: 'spoken' }
  | { type: 'speechFailed' }

export const initialCall: CallState = {
  mode: 'starting',
  fallback: null,
  muted: false,
  canSpeak: true,
  heard: '',
  known: null,
  queue: [],
  speaking: null,
}

/** The messages the agent speaks: what the agent and colleagues said to the guest. */
const replies = (rows: readonly MessageRow[]): Reply[] =>
  rows.filter((m) => m.visibility === 'guest' && (m.author_kind === 'agent' || m.author_kind === 'colleague')).map((m) => ({ id: m.id, text: m.body }))

/** Starts the next reply in the queue when nothing is being spoken. */
const next = (s: CallState): CallState => (s.speaking || s.queue.length === 0 ? s : { ...s, speaking: s.queue[0], queue: s.queue.slice(1) })

const silenced = (s: CallState): CallState => ({ ...s, canSpeak: false, speaking: null, queue: [] })

export function callReducer(s: CallState, e: CallEvent): CallState {
  switch (e.type) {
    case 'listening':
      return s.mode === 'typed' ? s : { ...s, mode: 'voice', fallback: null }
    case 'fellBack': {
      const typed = { ...s, mode: 'typed' as const, fallback: e.reason, heard: '' }
      // Without a mic the agent can still be heard; without Gradium it can't.
      return e.reason === 'no_mic' ? typed : silenced(typed)
    }
    case 'typeInstead':
      return { ...s, mode: 'typed', fallback: 'chosen', heard: '' }
    case 'talkInstead':
      // When the guest chose to type, or the connection dropped: worth another try. Without a mic or a key, not.
      return s.mode === 'typed' && canTalkAgain(s) ? { ...s, mode: 'starting', fallback: null, muted: false, canSpeak: true } : s
    case 'muted':
      return { ...s, muted: e.muted, heard: e.muted ? '' : s.heard }
    case 'partial':
      return s.mode === 'typed' ? s : { ...s, heard: e.text }
    case 'turn':
      return { ...s, heard: '' }
    case 'guestTalked':
      return s.speaking || s.queue.length ? { ...s, speaking: null, queue: [] } : s
    case 'messages': {
      const all = replies(e.rows)
      // What was said before the call is on screen, not read out.
      if (s.known === null) return e.loading ? s : { ...s, known: all.map((r) => r.id) }
      const known = new Set(s.known)
      const fresh = all.filter((r) => !known.has(r.id))
      if (fresh.length === 0) return s
      const withKnown = { ...s, known: [...s.known, ...fresh.map((r) => r.id)] }
      return s.canSpeak ? next({ ...withKnown, queue: [...s.queue, ...fresh] }) : withKnown
    }
    case 'spoken':
      return next({ ...s, speaking: null })
    case 'speechFailed':
      return silenced(s)
  }
}

export type OrbLook = 'idle' | 'listen' | 'think' | 'speak'

/** What the orb shows: speaking wins, then thinking while a turn is on its way, then listening while the mic is open. */
export function orbFor(s: CallState, thinking: boolean): OrbLook {
  if (s.speaking) return 'speak'
  if (thinking) return 'think'
  if (s.mode === 'voice' && !s.muted) return 'listen'
  return 'idle'
}

/** The guest may go back to talking: they chose to type, or the voice connection dropped (it may work again). */
export const canTalkAgain = (s: CallState) => s.fallback === 'chosen' || s.fallback === 'unavailable'

/** The mic is wanted open: voice mode (or starting it) and not muted. */
export const wantsMic = (s: CallState) => s.mode !== 'typed' && !s.muted
