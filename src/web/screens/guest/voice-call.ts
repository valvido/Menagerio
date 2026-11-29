// A voice call with the agent, as a state machine: what the orb shows, which
// replies get spoken, and when the guest falls back to typing. Pure: no React,
// no audio. VoiceScreen feeds it what happens and acts on what it says.
//
//   greet (Arbio speaks first) ──spoken──▶ ready ──press──▶ listen ──press──▶ think (the outbox sends guest.said, channel voice)
//                                           ▲                                  │ the reply arrives through live
//                                           └──────────spoken ─────── speak ◀──┘
//                                                                       │ press: interrupt ──▶ listen
//
// Turn taking is half duplex and press-to-talk: the mic is closed while Arbio
// speaks (so it never hears itself), while it thinks, and while waiting for the
// guest to press the orb. Pressing the orb starts speaking (interrupting Arbio
// if it is speaking); pressing again flushes and sends the turn.
//
// On a direct call (a colleague's voice, browser to browser) nothing is spoken
// by Arbio: the two talk as on a phone (the screen mutes and unmutes the guest
// with the orb). The colleague's words, transcribed, are not read out again.
import type { MessageRow } from './chat.ts'

/** Why voice stopped and the screen offers typing. no_mic: the mic was refused. off: no voice on this server. unavailable: Gradium broke. */
export type FallbackReason = 'no_mic' | 'off' | 'unavailable' | 'signed_out'

export type Reply = { id: string; text: string }

export type CallState = {
  /** ready: idle until the guest presses the orb. starting: opening the mic. voice: listening. typed: voice is not available. */
  mode: 'ready' | 'starting' | 'voice' | 'typed'
  fallback: FallbackReason | null
  /** Arbio greeted the guest (it speaks first, once). */
  greeted: boolean
  /** Replies are spoken out loud. False once speaking failed or voice is off. */
  canSpeak: boolean
  /** What the guest is saying in the current turn, as heard so far. */
  heard: string
  /** The guest said something and went quiet: the screen hints that pressing the orb sends it. */
  quiet: boolean
  /** The guest pressed to stop speaking: the turn is being flushed before closing the mic. */
  ending: boolean
  /** Ids of the replies already in the conversation (spoken or not). Null until the conversation first loaded. */
  known: readonly string[] | null
  /** Replies waiting to be spoken, oldest first. */
  queue: readonly Reply[]
  /** The reply being spoken now. */
  speaking: Reply | null
  /** Its sound has started. Until then (a pass, a socket, the first audio) Arbio still looks like it is thinking. */
  audible: boolean
  /** On a direct call with a colleague: their own voice, nothing spoken by Arbio. */
  direct: boolean
}

export type CallEvent =
  /** The guest pressed the orb to start speaking (also interrupts Arbio if it is speaking). */
  | { type: 'startSpeaking' }
  | { type: 'listening' }
  | { type: 'fellBack'; reason: FallbackReason }
  /** Try voice again after the connection dropped. */
  | { type: 'talkInstead' }
  /** The call opened: Arbio says hello first. */
  | { type: 'greet'; text: string }
  | { type: 'partial'; text: string }
  /** The guest went quiet after saying something. */
  | { type: 'quiet' }
  /** The guest pressed to stop speaking; the turn is flushing. */
  | { type: 'ending' }
  /** The guest pressed to stop speaking without having said anything (or cancelled while starting). */
  | { type: 'nothingSaid' }
  /** The guest finished a turn (by voice or typed); it is on its way. */
  | { type: 'turn' }
  /** The guest started talking: hide any quiet hint. */
  | { type: 'guestTalked' }
  /** The conversation as it is now. */
  | { type: 'messages'; rows: readonly MessageRow[]; loading: boolean }
  /** The reply being spoken can be heard now: its first sound plays. */
  | { type: 'audible' }
  /** The reply being spoken has finished. */
  | { type: 'spoken' }
  | { type: 'speechFailed' }
  /** A direct call with a colleague started (on) or ended (off). */
  | { type: 'direct'; on: boolean }

/** The greeting's id while it is spoken; it is not a message. */
export const GREETING_ID = 'greeting'

export const initialCall: CallState = {
  mode: 'ready',
  fallback: null,
  greeted: false,
  canSpeak: true,
  heard: '',
  quiet: false,
  ending: false,
  known: null,
  queue: [],
  speaking: null,
  audible: false,
  direct: false,
}

/** The messages the agent speaks: what the agent and colleagues said to the guest. */
const replies = (rows: readonly MessageRow[]): Reply[] =>
  rows.filter((m) => m.visibility === 'guest' && (m.author_kind === 'agent' || m.author_kind === 'colleague')).map((m) => ({ id: m.id, text: m.body }))

const recordingOf = (s: CallState) => s.mode === 'starting' || s.mode === 'voice'

/** Starts the next reply in the queue when nothing is being spoken and the guest is not recording a turn. */
const next = (s: CallState): CallState =>
  s.speaking || s.queue.length === 0 || recordingOf(s) || s.ending ? s : { ...s, speaking: s.queue[0], queue: s.queue.slice(1), audible: false }

const turnOver = { heard: '', quiet: false, ending: false }

const silenced = (s: CallState): CallState => ({ ...s, canSpeak: false, speaking: null, queue: [] })

export function callReducer(s: CallState, e: CallEvent): CallState {
  switch (e.type) {
    case 'startSpeaking':
      if (s.mode === 'typed' || s.ending) return s
      return { ...s, ...turnOver, mode: 'starting', fallback: null, speaking: null, queue: [] }
    case 'listening':
      return s.mode === 'starting' ? { ...s, mode: 'voice', fallback: null } : s
    case 'fellBack': {
      const typed = { ...s, ...turnOver, mode: 'typed' as const, fallback: e.reason }
      // Without a mic the agent can still be heard; without Gradium it can't.
      return e.reason === 'no_mic' ? typed : silenced(typed)
    }
    case 'talkInstead':
      // When the connection dropped: worth another try. Without a mic or a key, not.
      return s.mode === 'typed' && canTalkAgain(s) ? { ...s, ...turnOver, mode: 'starting', fallback: null, canSpeak: true } : s
    case 'greet':
      if (s.direct) return { ...s, greeted: true }
      return s.greeted ? s : s.canSpeak ? next({ ...s, greeted: true, queue: [{ id: GREETING_ID, text: e.text }, ...s.queue] }) : { ...s, greeted: true }
    case 'partial':
      return recordingOf(s) ? { ...s, heard: e.text, quiet: false } : s
    case 'quiet':
      return recordingOf(s) && s.heard ? { ...s, quiet: true } : s
    case 'ending':
      return recordingOf(s) ? { ...s, ending: true, quiet: false } : s
    case 'nothingSaid':
      return next({ ...s, ...turnOver, mode: s.mode === 'typed' ? 'typed' : 'ready' })
    case 'turn':
      return next({ ...s, ...turnOver, mode: s.mode === 'typed' ? 'typed' : 'ready' })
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
      // On a direct call the guest heard them already, in the colleague's own voice.
      return s.canSpeak && !s.direct ? next({ ...withKnown, queue: [...s.queue, ...fresh] }) : withKnown
    }
    case 'audible':
      return s.speaking ? { ...s, audible: true } : s
    case 'spoken':
      return next({ ...s, speaking: null, audible: false })
    case 'speechFailed':
      return silenced(s)
    case 'direct':
      if (e.on === s.direct) return s
      // Arbio stops mid-sentence: the person speaks now. Whatever was queued was heard from them.
      return e.on ? { ...s, ...turnOver, direct: true, mode: s.mode === 'typed' ? 'typed' : 'ready', speaking: null, queue: [], audible: false } : { ...s, direct: false }
  }
}

export type OrbLook = 'idle' | 'listen' | 'think' | 'speak'

/** What the orb shows: speaking wins, then thinking while a turn is closing or on its way, then listening while recording. */
export function orbFor(s: CallState, thinking: boolean): OrbLook {
  // A reply that arrived but cannot be heard yet: still thinking, so the screen does not fall silent. A hello is not thought about.
  if (s.speaking) return s.audible || s.speaking.id === GREETING_ID ? 'speak' : 'think'
  if (thinking || s.ending) return 'think'
  if (recordingOf(s)) return 'listen'
  return 'idle'
}

/**
 * What a press on the orb does.
 * start: opens the mic so the guest can speak.
 * interrupt: Arbio is speaking; stops it and opens the mic.
 * stop: closes the guest's turn, flushes trailing words, and sends it to Arbio.
 * none: thinking, flushing, or voice unavailable.
 */
export type OrbTap = 'start' | 'interrupt' | 'stop' | 'none'

export function tapFor(s: CallState, thinking: boolean): OrbTap {
  if (s.mode === 'typed' || s.ending) return 'none'
  if (s.speaking) return 'interrupt'
  if (recordingOf(s)) return 'stop'
  if (thinking) return 'none'
  return 'start'
}

/** The guest may try talking again: the voice connection dropped (it may work again). */
export const canTalkAgain = (s: CallState) => s.fallback === 'unavailable'

/** The mic is wanted open only while the guest is actively speaking (including flushing the end of a turn) and Arbio is not speaking. */
export const wantsMic = (s: CallState) => recordingOf(s) && !s.speaking
