// A voice call with the agent, as a state machine: what the orb shows, which
// replies get spoken, and when the guest falls back to typing. Pure: no React,
// no audio. VoiceScreen feeds it what happens and acts on what it says.
//
//   greet (Arbio speaks first) ──spoken──▶ listen ──tap: done──▶ think (the outbox sends guest.said, channel voice)
//                                          ▲                         │ the reply arrives through live
//                                          └──spoken / tap──── speak ◀┘
//
// Turn taking is half duplex: the mic is closed while Arbio speaks (so it never
// hears itself) and while it thinks. The guest ends their turn by tapping the
// orb; a silence only shows a hint that tapping sends it.
import type { MessageRow } from './chat.ts'

/** Why voice stopped and the screen offers typing. no_mic: the mic was refused. off: no voice on this server. unavailable: Gradium broke. */
export type FallbackReason = 'no_mic' | 'off' | 'unavailable' | 'signed_out'

export type Reply = { id: string; text: string }

export type CallState = {
  /** starting: opening the mic. voice: listening. typed: voice is not available, the guest types (in the chat). */
  mode: 'starting' | 'voice' | 'typed'
  fallback: FallbackReason | null
  /** The guest tapped the orb: the mic is closed and Arbio stops talking until they tap again. */
  paused: boolean
  /** Arbio greeted the guest (it speaks first, once). */
  greeted: boolean
  /** Replies are spoken out loud. False once speaking failed or voice is off. */
  canSpeak: boolean
  /** What the guest is saying in the current turn, as heard so far. */
  heard: string
  /** The guest said something and went quiet: the screen hints that tapping the orb sends it. */
  quiet: boolean
  /** The guest tapped "done": the turn is being closed (the last words may still be on their way). */
  ending: boolean
  /** Ids of the replies already in the conversation (spoken or not). Null until the conversation first loaded. */
  known: readonly string[] | null
  /** Replies waiting to be spoken, oldest first. */
  queue: readonly Reply[]
  /** The reply being spoken now. */
  speaking: Reply | null
}

export type CallEvent =
  | { type: 'listening' }
  | { type: 'fellBack'; reason: FallbackReason }
  /** Try voice again after the connection dropped. */
  | { type: 'talkInstead' }
  | { type: 'paused'; paused: boolean }
  /** The call opened: Arbio says hello first. */
  | { type: 'greet'; text: string }
  | { type: 'partial'; text: string }
  /** The guest went quiet after saying something. */
  | { type: 'quiet' }
  /** The guest tapped "done"; the turn is closing. */
  | { type: 'ending' }
  /** The guest tapped "done" without having said anything: the mic closes until they tap again. */
  | { type: 'nothingSaid' }
  /** The guest tapped the orb while Arbio spoke: it stops, and the mic opens. */
  | { type: 'interrupted' }
  /** The guest finished a turn (by voice or typed); it is on its way. */
  | { type: 'turn' }
  /** The guest started talking: stop speaking over them. */
  | { type: 'guestTalked' }
  /** The conversation as it is now. */
  | { type: 'messages'; rows: readonly MessageRow[]; loading: boolean }
  /** The reply being spoken has finished. */
  | { type: 'spoken' }
  | { type: 'speechFailed' }

/** The greeting's id while it is spoken; it is not a message. */
export const GREETING_ID = 'greeting'

export const initialCall: CallState = {
  mode: 'starting',
  fallback: null,
  paused: false,
  greeted: false,
  canSpeak: true,
  heard: '',
  quiet: false,
  ending: false,
  known: null,
  queue: [],
  speaking: null,
}

/** The messages the agent speaks: what the agent and colleagues said to the guest. */
const replies = (rows: readonly MessageRow[]): Reply[] =>
  rows.filter((m) => m.visibility === 'guest' && (m.author_kind === 'agent' || m.author_kind === 'colleague')).map((m) => ({ id: m.id, text: m.body }))

/** Starts the next reply in the queue when nothing is being spoken, and the guest is not in the middle of a turn. */
const next = (s: CallState): CallState => (s.speaking || s.queue.length === 0 || s.heard || s.ending ? s : { ...s, speaking: s.queue[0], queue: s.queue.slice(1) })

const turnOver = { heard: '', quiet: false, ending: false }

const silenced = (s: CallState): CallState => ({ ...s, canSpeak: false, speaking: null, queue: [] })

export function callReducer(s: CallState, e: CallEvent): CallState {
  switch (e.type) {
    case 'listening':
      return s.mode === 'typed' ? s : { ...s, mode: 'voice', fallback: null }
    case 'fellBack': {
      const typed = { ...s, ...turnOver, mode: 'typed' as const, fallback: e.reason }
      // Without a mic the agent can still be heard; without Gradium it can't.
      return e.reason === 'no_mic' ? typed : silenced(typed)
    }
    case 'talkInstead':
      // When the connection dropped: worth another try. Without a mic or a key, not.
      return s.mode === 'typed' && canTalkAgain(s) ? { ...s, mode: 'starting', fallback: null, paused: false, canSpeak: true } : s
    case 'paused':
      // Pausing stops Arbio mid-sentence too: what it was going to say stays on screen.
      return e.paused ? { ...s, ...turnOver, paused: true, speaking: null, queue: [] } : { ...s, paused: false }
    case 'greet':
      return s.greeted ? s : s.canSpeak && !s.paused ? next({ ...s, greeted: true, queue: [{ id: GREETING_ID, text: e.text }, ...s.queue] }) : { ...s, greeted: true }
    case 'partial':
      return s.mode === 'typed' ? s : { ...s, heard: e.text, quiet: false }
    case 'quiet':
      return s.mode === 'typed' || !s.heard ? s : { ...s, quiet: true }
    case 'ending':
      return { ...s, ending: true, quiet: false }
    case 'nothingSaid':
      return next({ ...s, ...turnOver, paused: true })
    case 'interrupted':
      return { ...s, paused: false, speaking: null, queue: [] }
    case 'turn':
      return next({ ...s, ...turnOver })
    case 'guestTalked':
      return { ...s, quiet: false }
    case 'messages': {
      const all = replies(e.rows)
      // What was said before the call is on screen, not read out.
      if (s.known === null) return e.loading ? s : { ...s, known: all.map((r) => r.id) }
      const known = new Set(s.known)
      const fresh = all.filter((r) => !known.has(r.id))
      if (fresh.length === 0) return s
      const withKnown = { ...s, known: [...s.known, ...fresh.map((r) => r.id)] }
      // Paused: the reply shows on screen but is not read out, now or after resuming.
      return s.canSpeak && !s.paused ? next({ ...withKnown, queue: [...s.queue, ...fresh] }) : withKnown
    }
    case 'spoken':
      return next({ ...s, speaking: null })
    case 'speechFailed':
      return silenced(s)
  }
}

export type OrbLook = 'idle' | 'listen' | 'think' | 'speak'

/** What the orb shows: speaking wins, then thinking while a turn is closing or on its way, then listening while the mic is open. */
export function orbFor(s: CallState, thinking: boolean): OrbLook {
  if (s.speaking) return 'speak'
  if (thinking || s.ending) return 'think'
  if (s.mode === 'voice' && !s.paused) return 'listen'
  return 'idle'
}

/**
 * What a tap on the orb does.
 * interrupt: Arbio is speaking; it stops and the mic opens.
 * send: the guest is talking; their turn ends and goes to Arbio.
 * pause: closes the mic (while it opens, or while Arbio thinks: its answer is then shown, not read out).
 * resume: opens the mic again.
 */
export type OrbTap = 'interrupt' | 'send' | 'pause' | 'resume' | 'none'

export function tapFor(s: CallState, thinking: boolean): OrbTap {
  if (s.mode === 'typed' || s.ending) return 'none'
  if (s.speaking) return 'interrupt'
  if (s.paused) return 'resume'
  if (thinking || s.mode === 'starting') return 'pause'
  return 'send'
}

/** The guest may try talking again: the voice connection dropped (it may work again). */
export const canTalkAgain = (s: CallState) => s.fallback === 'unavailable'

/** The mic is wanted open: voice mode (or starting it), not paused, and Arbio is not speaking. (The screen also keeps it closed while Arbio thinks.) */
export const wantsMic = (s: CallState) => s.mode !== 'typed' && !s.paused && !s.speaking
