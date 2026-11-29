// Live assist's calls (src/server/routes/calls.ts), admin only. Reading the
// calls and their lines is the live module's job; this asks the server for the
// copilot panel, starts a call from a case and does what a colleague does on a call.
import type { JobDraft } from '../../../domain/events'
import { supabase } from '../../session'

/** GET /api/calls/:id/assist, as src/server/calls answers it. */
export type Assist = {
  sayNext: { draftId: string; text: string } | null
  playbook: { source: 'workflow' | 'rule'; title: string; steps: { n: number; text: string }[]; current: number | null } | null
  proposals: { id: string; title: string; team: string; urgency: string; scope: string; job: JobDraft; caseIds: string[]; opened: boolean }[]
  lookedUp: { label: string; value: string }[]
  tags: string[]
}

export type CallAnswer<T> = { ok: true; value: T } | { ok: false; error: string }

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<CallAnswer<T>> {
  const token = (await supabase.auth.getSession()).data.session?.access_token
  if (!token) return { ok: false, error: 'You are signed out.' }
  try {
    const res = await fetch(path ? `/api/calls/${path}` : '/api/calls', {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(30_000),
    })
    const json = (await res.json().catch(() => ({}))) as T & { reason?: string; error?: string }
    if (res.ok) return { ok: true, value: json }
    return { ok: false, error: json.reason ?? json.error ?? 'The server said no.' }
  } catch {
    return { ok: false, error: 'The server could not be reached. Try again.' }
  }
}

export const callsApi = {
  /** Call guest: starts a call with the case's guest, yours at once (or the one already open). */
  dial: (caseId: string) => request<{ call: { id: string } }>('POST', '', { caseId }),
  assist: (id: string) => request<Assist>('GET', `${id}/assist`),
  answer: (id: string) => request<unknown>('POST', `${id}/answer`, {}),
  say: (id: string, turn: { id: string; text: string; draftId?: string }) => request<unknown>('POST', `${id}/say`, turn),
  shorter: (id: string, text: string) => request<{ text: string }>('POST', `${id}/shorter`, { text }),
  end: (id: string, handBack: boolean) => request<unknown>('POST', `${id}/end`, { handBack }),
  /** Voice to voice (direct), or translated in the agent's voice (relayed). */
  mode: (id: string, mode: 'direct' | 'relayed') => request<unknown>('POST', `${id}/mode`, { mode }),
}
