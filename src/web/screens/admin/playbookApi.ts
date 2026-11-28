// Approving and rejecting learned rules. Rules are not case events, so this is
// not api.send: it posts to the playbook route (src/server/routes/playbook.ts).
import { supabase } from '../../session'

export type RuleDecisionError = 'forbidden' | 'not_waiting' | 'not_found' | 'signed_out' | 'unavailable'

export async function decideRule(ruleId: string, decision: 'approve' | 'reject'): Promise<{ ok: true } | { ok: false; error: RuleDecisionError }> {
  const token = (await supabase.auth.getSession()).data.session?.access_token
  if (!token) return { ok: false, error: 'signed_out' }
  try {
    const res = await fetch(`/api/rules/${encodeURIComponent(ruleId)}/${decision}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
    })
    if (res.ok) return { ok: true }
    if (res.status === 401) return { ok: false, error: 'signed_out' }
    if (res.status === 403) return { ok: false, error: 'forbidden' }
    if (res.status === 404) return { ok: false, error: 'not_found' }
    if (res.status === 409) return { ok: false, error: 'not_waiting' }
    return { ok: false, error: 'unavailable' }
  } catch {
    return { ok: false, error: 'unavailable' }
  }
}

export type VoiceSaveError = 'forbidden' | 'invalid' | 'stale' | 'signed_out' | 'unavailable'

/** Save a new version of the agent's voice, edited from version `basedOn` (null: none yet). */
export async function saveVoice(body: string, basedOn: string | null): Promise<{ ok: true } | { ok: false; error: VoiceSaveError }> {
  const token = (await supabase.auth.getSession()).data.session?.access_token
  if (!token) return { ok: false, error: 'signed_out' }
  try {
    const res = await fetch('/api/playbook/voice', {
      method: 'PUT',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ body, basedOn }),
    })
    if (res.ok) return { ok: true }
    if (res.status === 400) return { ok: false, error: 'invalid' }
    if (res.status === 401) return { ok: false, error: 'signed_out' }
    if (res.status === 403) return { ok: false, error: 'forbidden' }
    if (res.status === 409) return { ok: false, error: 'stale' }
    return { ok: false, error: 'unavailable' }
  } catch {
    return { ok: false, error: 'unavailable' }
  }
}
