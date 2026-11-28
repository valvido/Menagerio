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
