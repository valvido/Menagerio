// The emails the agent sends (to the cleaning partner, a technician, a
// back-office team): rows of notifications with channel 'email'. The fake
// sender delivers nothing; the admin sees who was told what. Pure, no React.
import type { Tables } from '../../../../domain/db.types'
import { teamLabel } from '../../../../domain/teams'

export type NotificationRow = Tables<'notifications'>

/** One email as the admin reads it. */
export type Email = {
  id: string
  /** The person or team in the directory, or the address when nobody matches. */
  to: string
  address: string
  subject: string
  body: string
  status: NotificationRow['status']
  caseId: string | null
  jobId: string | null
  /** When it was sent, or queued while still pending. */
  at: string
  lastError: string | null
}

/** Email rows, newest first, with the recipient's name from the directory. */
export function emailList(rows: readonly NotificationRow[], nameOf: (personId: string) => string | undefined): Email[] {
  return rows
    .filter((r) => r.channel === 'email')
    .map((r) => ({
      id: r.id,
      to: (r.to_person_id && nameOf(r.to_person_id)) || r.to_address,
      address: r.to_address,
      subject: r.subject ?? '(no subject)',
      body: r.body,
      status: r.status,
      caseId: r.case_id,
      jobId: r.job_id,
      at: r.sent_at ?? r.created_at,
      lastError: r.last_error,
    }))
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime() || b.id.localeCompare(a.id))
}

/** Matches every word of the search, in any order, against recipient, address, subject, body, case and job. */
export function matchesEmail(email: Email, search: string): boolean {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const text = [email.to, email.address, email.subject, email.body, email.caseId, email.jobId].filter(Boolean).join(' ').toLowerCase()
  return words.every((w) => text.includes(w))
}

const STATUS: Record<NotificationRow['status'], string> = { pending: 'Sending', sent: 'Sent', failed: 'Failed' }
export const emailStatusLabel = (status: NotificationRow['status']) => STATUS[status]

/** What an email_sent event on a case timeline carries, or null when its data is not one. */
export type EmailOnTimeline = { to: string; address: string; subject: string; body: string }

export function emailFromEventData(data: unknown): EmailOnTimeline | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  const text = (v: unknown) => (typeof v === 'string' ? v : '')
  if (!text(d.body) && !text(d.subject)) return null
  return { to: teamLabel(text(d.to)) || text(d.address), address: text(d.address), subject: text(d.subject), body: text(d.body) }
}
