// Building management on the web: Property Management reads the emails from
// Supabase (row-level security) and sends one through the server; the
// building management's reply form talks to the server's public routes.
import type { EmailFacts, ReplyStatus } from '../../../domain/building'
import { supabase } from '../../session'

/** The columns staff may read: everything but the token hash. */
const COLUMNS =
  'id, place_resource_id, job_id, case_ids, to_name, to_address, facts, subject, body, status, drafted_at, sent_at, sent_by_id, token_expires_at, answered_at, reply_status, reply_back_on, reply_company, reply_name, reply_note'

export type BuildingEmailRow = {
  id: string
  job_id: string | null
  case_ids: string[]
  to_name: string
  to_address: string
  facts: EmailFacts
  subject: string | null
  status: 'draft' | 'sent' | 'answered'
  drafted_at: string
  sent_at: string | null
  answered_at: string | null
  reply_status: ReplyStatus | null
  reply_back_on: string | null
  reply_company: string | null
  reply_name: string | null
  reply_note: string | null
}

export async function emailsOfJob(jobId: string): Promise<BuildingEmailRow[]> {
  const { data, error } = await supabase.from('building_emails').select(COLUMNS).eq('job_id', jobId).order('drafted_at', { ascending: false })
  if (error) throw new Error(error.message)
  return data as unknown as BuildingEmailRow[]
}

export async function emailById(id: string): Promise<BuildingEmailRow | null> {
  const { data, error } = await supabase.from('building_emails').select(COLUMNS).eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  return data as unknown as BuildingEmailRow | null
}

export type Sent = { sentAt: string; to: string; subject: string; replyUrl: string | null }

/** Sends the email with the facts as edited. Answers what was sent, or why not in words. */
export async function sendEmail(id: string, facts: EmailFacts): Promise<{ ok: true; sent: Sent } | { ok: false; error: string }> {
  const token = (await supabase.auth.getSession()).data.session?.access_token
  if (!token) return { ok: false, error: 'You are signed out. Sign in again.' }
  try {
    const res = await fetch(`/api/building-emails/${id}/send`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ facts }),
    })
    const body = (await res.json().catch(() => ({}))) as Partial<Sent> & { error?: string; reason?: string }
    if (res.ok) return { ok: true, sent: body as Sent }
    if (res.status === 409) return { ok: false, error: 'This email was sent already.' }
    if (res.status === 400) return { ok: false, error: `Please check the fields: ${body.reason ?? 'something is missing'}.` }
    if (res.status === 502) return { ok: false, error: `The email was not sent: ${body.reason ?? 'the mail service refused it'}. Try again.` }
    return { ok: false, error: 'The email could not be sent. Try again.' }
  } catch {
    return { ok: false, error: 'The server could not be reached. Try again.' }
  }
}

export type ReplyForm = { subject: string; place: string; problem: string; flats: string; since: string; sentAt: string; from: string }

/** Why a reply link does not open the form. */
export type LinkClosed = 'unknown' | 'expired' | 'answered' | 'too_many_requests' | 'unavailable'

const closedBy = async (res: Response): Promise<LinkClosed> => {
  if (res.status === 404) return 'unknown'
  if (res.status === 429) return 'too_many_requests'
  if (res.status === 410) {
    const body = (await res.json().catch(() => ({}))) as { error?: string }
    return body.error === 'answered' ? 'answered' : 'expired'
  }
  return 'unavailable'
}

export async function loadReplyForm(token: string): Promise<{ ok: true; form: ReplyForm } | { ok: false; closed: LinkClosed }> {
  try {
    const res = await fetch(`/api/building/reply/${encodeURIComponent(token)}`)
    if (res.ok) return { ok: true, form: ((await res.json()) as { form: ReplyForm }).form }
    return { ok: false, closed: await closedBy(res) }
  } catch {
    return { ok: false, closed: 'unavailable' }
  }
}

export type ReplyToSend = { status: ReplyStatus; backOn?: string; company?: string; name: string; note?: string }

export async function sendReply(token: string, reply: ReplyToSend): Promise<{ ok: true } | { ok: false; closed: LinkClosed } | { ok: false; issues: string[] }> {
  try {
    const res = await fetch(`/api/building/reply/${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(reply),
    })
    if (res.ok) return { ok: true }
    if (res.status === 400) return { ok: false, issues: ((await res.json().catch(() => ({}))) as { issues?: string[] }).issues ?? ['Please check the form.'] }
    return { ok: false, closed: await closedBy(res) }
  } catch {
    return { ok: false, closed: 'unavailable' }
  }
}
