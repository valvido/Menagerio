// A direct call: the guest's and the colleague's browsers talk voice to voice
// (WebRTC), so the guest hears a person, not the agent's voice. The two meet in
// the call's room, a secret from the server, on Supabase Realtime, and connect
// through STUN (and TURN, when the server has one).
//
//   const line = openLine({ room, role: 'colleague', iceServers, onState })
//   line.setMuted(true) · line.level() · line.sendMode('relayed') · line.close()
//
//   useLine(room, 'guest', { onMode })   // in a screen: opens while room is set, closes after
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../session'
import { openLine } from './internal/open.ts'
import type { LineRole, VoiceMode } from './protocol.ts'
import type { IceServer, Line, LineState } from './types.ts'

export { openLine } from './internal/open.ts'
export { initialProtocol, protocolStep, type LineRole, type ProtocolAction, type ProtocolInput, type ProtocolState, type Signal, type VoiceMode } from './protocol.ts'
export type { IceServer, Line, LineOptions, LineState } from './types.ts'

/** How two browsers reach each other, from our server (STUN, and TURN when set). A public STUN server when it cannot say. */
export async function fetchIceServers(): Promise<IceServer[]> {
  const fallback = [{ urls: 'stun:stun.l.google.com:19302' }]
  try {
    const token = (await supabase.auth.getSession()).data.session?.access_token
    if (!token) return fallback
    const res = await fetch('/api/calls/ice', { headers: { authorization: `Bearer ${token}` }, cache: 'no-store', signal: AbortSignal.timeout(10_000) })
    return res.ok ? ((await res.json()) as { iceServers: IceServer[] }).iceServers : fallback
  } catch {
    return fallback
  }
}

/** Whether this browser can make a direct call at all. */
export const canCallDirect = () => typeof RTCPeerConnection !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)

export type UseLine = { state: LineState | 'off'; setMuted(muted: boolean): void; level: () => number; sendMode(mode: VoiceMode): void }

/** The direct call while `room` is set: opened then, closed when it goes or the screen does. */
export function useLine(room: string | null, role: LineRole, options: { onMode?(mode: VoiceMode): void } = {}): UseLine {
  const [state, setState] = useState<LineState | 'off'>('off')
  const line = useRef<Line | null>(null)
  // A mute pressed before the line opened still holds once it does.
  const muted = useRef(false)
  const onMode = useRef(options.onMode)
  useEffect(() => {
    onMode.current = options.onMode
  })
  useEffect(() => {
    if (!room || !canCallDirect()) return
    let cancelled = false
    void fetchIceServers().then((iceServers) => {
      if (cancelled) return
      line.current = openLine({ room, role, iceServers, onState: setState, onMode: (m) => onMode.current?.(m) })
      line.current.setMuted(muted.current)
      setState('waiting')
    })
    return () => {
      cancelled = true
      line.current?.close()
      line.current = null
      setState('off')
    }
  }, [room, role])
  // The same functions every render: the orb keeps its level getter.
  const actions = useMemo(
    () => ({
      setMuted: (next: boolean) => {
        muted.current = next
        line.current?.setMuted(next)
      },
      level: () => line.current?.level() ?? 0,
      sendMode: (mode: VoiceMode) => line.current?.sendMode(mode),
    }),
    [],
  )
  return { state: room ? state : 'off', ...actions }
}
