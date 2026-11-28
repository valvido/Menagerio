// The building management screens' decisions, pure: what the reply form
// sends, which field an error belongs to, and how staff read an answer.
import { REPLY_STATUS_LABEL, type ReplyStatus } from '../../../domain/building'
import { atBerlin, whenForGuest } from '../../../domain/time'
import type { ReplyToSend } from './api'

export type ReplyDraft = { status: ReplyStatus | null; backOn: string; company: string; name: string; note: string }

/** Whether a status asks for the expected time: planned needs it, on it today may give it. */
export const asksForTime = (status: ReplyStatus | null) => status === 'planned' || status === 'on_it_today'

/** A datetime-local value ("2026-11-30T12:00"), read as Berlin time, as an ISO time; null when it is not one. */
export function berlinLocalToIso(value: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(value.trim())
  return m ? atBerlin(m[1], m[2]).toISOString() : null
}

export type FieldErrors = Partial<Record<'status' | 'backOn' | 'name', string>>

/**
 * What the form sends, or what to fix first. The expected time goes only with
 * a status that asks for it; empty fields are left out.
 */
export function replyToSend(draft: ReplyDraft): { ok: true; reply: ReplyToSend } | { ok: false; errors: FieldErrors } {
  const errors: FieldErrors = {}
  if (!draft.status) errors.status = 'Choose what is going on.'
  const backOn = asksForTime(draft.status) && draft.backOn.trim() ? berlinLocalToIso(draft.backOn) : null
  if (asksForTime(draft.status) && draft.backOn.trim() && !backOn) errors.backOn = 'Give a date and a time.'
  if (draft.status === 'planned' && !draft.backOn.trim()) errors.backOn = 'When will it work again?'
  if (!draft.name.trim()) errors.name = 'Your name, so we know who answered.'
  if (Object.keys(errors).length || !draft.status) return { ok: false, errors }
  const reply: ReplyToSend = { status: draft.status, name: draft.name.trim() }
  if (backOn) reply.backOn = backOn
  if (draft.company.trim()) reply.company = draft.company.trim()
  if (draft.note.trim()) reply.note = draft.note.trim()
  return { ok: true, reply }
}

/** The server's issues ("backOn: the expected time has passed") on the fields they are about. */
export function errorsFromServer(issues: readonly string[]): FieldErrors {
  const errors: FieldErrors = {}
  for (const issue of issues) {
    const [field, ...rest] = issue.split(': ')
    const message = rest.join(': ')
    if (field === 'backOn') errors.backOn = message.charAt(0).toUpperCase() + message.slice(1) + '.'
    else if (field === 'name') errors.name = 'Your name, so we know who answered.'
    else if (field === 'status') errors.status = 'Choose what is going on.'
  }
  return errors
}

/** The answer as staff read it: "Planned · back on Monday 30 November at 12:00". */
export function answerLine(row: { reply_status: ReplyStatus | null; reply_back_on: string | null }, now: Date): string | null {
  if (!row.reply_status) return null
  const label = { on_it_today: 'On it today', planned: 'Planned', not_the_building: 'Not the building', back_on: 'Back on' }[row.reply_status]
  return row.reply_back_on ? `${label} · back ${whenForGuest(new Date(row.reply_back_on), now)}` : label
}

export const STATUS_OPTIONS = (Object.keys(REPLY_STATUS_LABEL) as ReplyStatus[]).map((value) => ({ value, label: REPLY_STATUS_LABEL[value] }))
