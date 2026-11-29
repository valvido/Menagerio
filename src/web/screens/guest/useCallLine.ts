// The guest's live call with a colleague, while the voice screen is open:
// asked of the server every few seconds (a guest cannot read calls herself),
// so the screen learns when a colleague answers, switches the call, or ends it.
import { useEffect, useState } from 'react'
import type { VoiceMode } from '../../line'
import { supabase } from '../../session'

export type CallLine = { callId: string; room: string; mode: VoiceMode; colleagueName: string }

const EVERY_MS = 4000

async function fetchLine(): Promise<CallLine | null | undefined> {
  try {
    const token = (await supabase.auth.getSession()).data.session?.access_token
    if (!token) return null
    const res = await fetch('/api/calls/mine', { headers: { authorization: `Bearer ${token}` }, cache: 'no-store', signal: AbortSignal.timeout(8000) })
    if (!res.ok) return undefined
    return ((await res.json()) as { line: CallLine | null }).line
  } catch {
    // Offline for a moment: keep what we had.
    return undefined
  }
}

/** The live call, or null. `switched` applies the colleague's switch at once, before the next ask confirms it. */
export function useCallLine(): { line: CallLine | null; switched(mode: VoiceMode): void } {
  const [line, setLine] = useState<CallLine | null>(null)
  useEffect(() => {
    let stopped = false
    const ask = async () => {
      const next = await fetchLine()
      if (stopped || next === undefined) return
      // The same call in the same mode keeps its object, so nothing reconnects.
      setLine((before) => (before && next && before.callId === next.callId && before.room === next.room && before.mode === next.mode ? before : next))
    }
    void ask()
    const timer = setInterval(() => void ask(), EVERY_MS)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [])
  return { line, switched: (mode) => setLine((before) => (before ? { ...before, mode } : before)) }
}
