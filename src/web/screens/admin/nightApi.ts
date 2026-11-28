// The night phone (src/server/routes/night.ts), admin only: what the call
// screen shows, the night's actions, and the morning handover.
import type { Mark, NightStep, Warning, NightLog } from '../../../domain/night'
import { supabase } from '../../session'

/** GET /api/night/calls/:id, as src/server/night answers it. */
export type NightBrief = {
  call: { id: string; status: 'ringing' | 'live' | 'ended'; colleagueId: string | null; rangAt: string; answeredAt: string | null }
  caseId: string
  caller: { name: string; unitName: string; language: string }
  happened: { at: string; text: string; ok: boolean }[]
  warnings: Warning[]
  steps: NightStep[]
  workflow: { name: string; step: string | null; n: number | null; of: number } | null
  after: string | null
  alsoOpen: { caseId: string; title: string; mark: 'contained' | 'watch' }[]
}

/** GET /api/night/handover. `id` is null while it is the agent's draft. */
export type Handover = {
  id: string | null
  shiftStart: string
  shiftEnd: string
  from: { id: string; name: string } | null
  to: { id: string; name: string } | null
  team: { id: string; name: string }[]
  lines: { caseId: string; mark: Mark; title: string; line: string; confirmedBy: { id: string; name: string } | null }[]
  log: NightLog
  handedAt: string | null
}

export type Answer<T> = { ok: true; value: T } | { ok: false; error: string }

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<Answer<T>> {
  const token = (await supabase.auth.getSession()).data.session?.access_token
  if (!token) return { ok: false, error: 'You are signed out.' }
  try {
    const res = await fetch(`/api/night/${path}`, {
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

export const nightApi = {
  brief: (callId: string) => request<NightBrief>('GET', `calls/${callId}`),
  sendKeyBox: (caseId: string) => request<{ sms: boolean }>('POST', `cases/${caseId}/key-box`, {}),
  called: (caseId: string, personId: string) => request<unknown>('POST', `cases/${caseId}/called`, { personId }),
  handover: () => request<Handover>('GET', 'handover'),
  handOver: (input: { toId: string; lines: { caseId: string; mark: Mark; line: string }[] }) => request<{ id: string }>('POST', 'handover', input),
  confirm: (handoverId: string, caseId: string) => request<unknown>('POST', `handover/${handoverId}/confirm`, { caseId }),
}
