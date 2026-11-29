// The case page's language help (src/server/routes/language.ts), admin only:
// the agent's draft shorter or warmer, translations both ways, and the case brief.
import type { BriefInput } from './logic/brief'
import { supabase } from '../../session'

export type CaseBrief = { summary: string; facts: string[]; nextSteps: string[] }

export type LanguageAnswer<T> = { ok: true; value: T } | { ok: false; error: string }

async function post<T>(path: string, body: unknown): Promise<LanguageAnswer<T>> {
  const token = (await supabase.auth.getSession()).data.session?.access_token
  if (!token) return { ok: false, error: 'You are signed out.' }
  try {
    const res = await fetch(`/api/language/${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    })
    const json = (await res.json().catch(() => ({}))) as T & { reason?: string; error?: string }
    if (res.ok) return { ok: true, value: json }
    return { ok: false, error: json.reason ?? json.error ?? 'The server said no.' }
  } catch {
    return { ok: false, error: 'The server could not be reached. Try again.' }
  }
}

export const languageApi = {
  rewrite: (text: string, how: 'shorter' | 'warmer') => post<{ text: string }>('rewrite', { text, how }),
  /** `to`: ISO 639-1, e.g. "it". */
  /** The case summed up for the operator: what happened, key facts, what to do next. */
  brief: (input: BriefInput) => post<CaseBrief>('brief', input),
  translate: (texts: string[], to: string) => post<{ translations: { text: string; from: string }[] }>('translate', { texts, to }),
}
