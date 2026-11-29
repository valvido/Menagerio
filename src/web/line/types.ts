import type { LineRole, VoiceMode } from './protocol.ts'

/**
 * waiting: in the room, the other side is not (yet).
 * connecting: the two browsers are connecting, or reconnecting after a drop.
 * connected: voice to voice.
 * no_mic: the mic was refused; the other side can still be heard.
 */
export type LineState = 'waiting' | 'connecting' | 'connected' | 'no_mic'

export type IceServer = { urls: string | string[]; username?: string; credential?: string }

export type LineOptions = {
  /** The call's room: a secret both sides got from the server. */
  room: string
  role: LineRole
  iceServers: IceServer[]
  onState(state: LineState): void
  /** Guest: the colleague switched the call. */
  onMode?(mode: VoiceMode): void
}

export type Line = {
  /** Mutes or unmutes this side's mic on the call. */
  setMuted(muted: boolean): void
  /** The other side's voice level now, 0..1, for the orb or an avatar ring. */
  level(): number
  /** Colleague: tell the guest's screen at once that the call switched. */
  sendMode(mode: VoiceMode): void
  /** Leaves the call: the other side hears bye, the mic is released. */
  close(): void
}
