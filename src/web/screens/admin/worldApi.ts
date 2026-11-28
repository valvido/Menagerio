// The world player's controls (src/server/routes/world.ts), admin only. The
// routes exist only when the server runs with WORLD=on: a 404 means there is
// no world to play, and the demo control stays hidden.
import { CLOCK_MOVED } from '../../api'
import { supabase } from '../../session'
import type { Situation, WorldState } from './logic/demo'

export type WorldAnswer = { ok: true; state: WorldState } | { ok: false; error: 'off' | 'forbidden' | 'signed_out' | 'unavailable' }

async function call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<WorldAnswer> {
  const token = (await supabase.auth.getSession()).data.session?.access_token
  if (!token) return { ok: false, error: 'signed_out' }
  try {
    const res = await fetch(`/api/world${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    // Any answer to a POST may mean the clock moved (a play can fail half way): screens read it again.
    if (method === 'POST') window.dispatchEvent(new Event(CLOCK_MOVED))
    if (res.status === 404) return { ok: false, error: 'off' }
    if (res.status === 401) return { ok: false, error: 'signed_out' }
    if (res.status === 403) return { ok: false, error: 'forbidden' }
    if (!res.ok) return { ok: false, error: 'unavailable' }
    const json = (await res.json()) as WorldState | { state: WorldState }
    return { ok: true, state: 'state' in json ? json.state : json }
  } catch {
    return { ok: false, error: 'unavailable' }
  }
}

const only = (situation: Situation | 'all') => (situation === 'all' ? {} : { situation })

export const world = {
  state: () => call('GET', ''),
  next: (situation: Situation | 'all') => call('POST', '/next', only(situation)),
  playUntil: (until: string, situation: Situation | 'all') => call('POST', '/play', { until, ...only(situation) }),
  reset: () => call('POST', '/reset'),
}
