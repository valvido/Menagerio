// The night phone's decisions, without React: which call the night screen opens.
import type { CallRow } from './calls'

/**
 * The call the night screen opens: the one asked for by id, else the call you
 * are on, else the call ringing for you (routed to the night phone), longest
 * ringing first. Null when there is none.
 */
export function nightCallOf(calls: readonly CallRow[], me: string, id?: string): CallRow | null {
  if (id) return calls.find((c) => c.id === id) ?? null
  const mine = calls.find((c) => c.status === 'live' && c.colleague_id === me)
  if (mine) return mine
  const ringing = calls.filter((c) => c.status === 'ringing' && c.routed_to_id === me).sort((a, b) => a.rang_at.localeCompare(b.rang_at))
  return ringing[0] ?? null
}
