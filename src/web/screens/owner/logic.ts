// The owner app's rules and words, pure: what a consent request says, what the
// owner may send, and how the month reads. Rows come from owner_requests(),
// owner_updates(), owner_month() and owner_profile().
import { decisionOptionsSchema, type DecisionOption, type OwnerAnswer } from '../../../domain/events'
import type { Database } from '../../../domain/db.types.ts'

type Fn<N extends keyof Database['public']['Functions']> = Database['public']['Functions'][N]['Returns']

/** The generated types say every returned column is set; these may be null. */
type Nullable<T, K extends keyof T> = Omit<T, K> & { [P in K]: T[P] | null }

export type OwnerRequest = Nullable<
  Fn<'owner_requests'>[number],
  'case_id' | 'details' | 'technician' | 'guests_now' | 'decision' | 'asked_at' | 'choice' | 'signed_as' | 'call_asked_at'
>
export type OwnerUpdate = Nullable<Fn<'owner_updates'>[number], 'report' | 'reported_at'>
export type OwnerMonth = Fn<'owner_month'>[number]
export type OwnerProfile = Nullable<Fn<'owner_profile'>[number], 'contact_name' | 'contact_phone'>

const TZ = 'Europe/Berlin'
const day = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short' })
const weekdayDay = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' })
const dayTime = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const monthName = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, month: 'long' })
const hourIn = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' })
const euro = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })

/** A date-only value ("2026-12-01") as a date in Berlin, so it never shifts a day. */
const dateOnly = (value: string) => new Date(`${value}T12:00:00Z`)

/** The request's options; none when the stored options are not well formed. */
export function optionsOf(request: Pick<OwnerRequest, 'options'>): DecisionOption[] {
  const parsed = decisionOptionsSchema.safeParse(request.options)
  return parsed.success ? parsed.data : []
}

/** Under an option: its cost, and whether it stays within the agreed budget (no owner consent needed) or goes above it. */
export function optionNote(option: DecisionOption): string {
  const budget = option.needsOwnerConsent ? 'above the agreed budget' : 'within the agreed budget'
  return option.costEur === undefined ? budget : `${euro.format(option.costEur)} · ${budget}`
}

/** The question on the home card: "Monday 08:00, normal rate, or Replace the boiler?" */
export function question(options: DecisionOption[]): string {
  if (options.length === 0) return 'Your written OK is needed.'
  return `${options.map((o) => o.label).join(', or ')}?`
}

type Guests = { adults?: number; children?: number; infants?: number; until?: string }
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Who stays in the flat now, only how many ("2 adults and 1 child, until Tue 1 Dec"); null when nobody does. */
export function guestsNow(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null
  const g = value as Guests
  const kids = (g.children ?? 0) + (g.infants ?? 0)
  const parts = [g.adults ? plural(g.adults, 'adult', 'adults') : null, kids ? plural(kids, 'child', 'children') : null].filter(Boolean)
  if (parts.length === 0) return null
  return `${parts.join(' and ')}${g.until ? `, until ${weekdayDay.format(dateOnly(g.until))}` : ''}`
}

/** Earlier repairs of the flat, oldest first ("12 Nov · No heating, gas boiler shows F.28"). */
export function earlierRepairs(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((e): e is { on: string; what: string } => typeof e?.on === 'string' && typeof e?.what === 'string')
    .map((e) => `${day.format(dateOnly(e.on))} · ${e.what}`)
}

/** Where a request stands for the owner. */
export type RequestState =
  | { kind: 'open' } // waiting for the owner's answer
  | { kind: 'call_asked'; at: string } // the owner asked for a call; Property Management calls
  | { kind: 'answered'; label: string; at: string | null } // the owner chose an option in writing
  | { kind: 'closed' } // decided without the owner's choice, or refused

export function requestState(request: OwnerRequest): RequestState {
  if (request.open && request.call_asked_at) return { kind: 'call_asked', at: request.call_asked_at }
  if (request.open) return { kind: 'open' }
  const chosen = optionsOf(request).find((o) => o.id === request.choice)
  if (chosen) return { kind: 'answered', label: chosen.label, at: request.asked_at }
  return { kind: 'closed' }
}

/** One line for where a request stands, under its title. */
export function stateLine(state: RequestState): string {
  switch (state.kind) {
    case 'open':
      return 'Waiting for your written OK'
    case 'call_asked':
      return `You asked for a call (${dayTime.format(new Date(state.at))}). Property Management calls you.`
    case 'answered':
      return `You chose “${state.label}” in writing${state.at ? ` on ${dayTime.format(new Date(state.at))}` : ''}.`
    case 'closed':
      return 'Decided by Property Management.'
  }
}

/** What the owner has filled in on the consent screen. `choice` is an option id, 'call', or nothing yet. */
export type ConsentForm = { choice: string | null; name: string; agreed: boolean }

/**
 * The answer to send, or why not yet. Choosing an option needs the name and
 * "I agree in writing"; asking for a call needs only the name.
 */
export function answerFrom(form: ConsentForm, options: DecisionOption[]): { ok: true; answer: OwnerAnswer; signedAs: string } | { ok: false; reason: string } {
  const signedAs = form.name.trim()
  if (form.choice === null) return { ok: false, reason: 'Choose one.' }
  if (!signedAs) return { ok: false, reason: 'Write your name.' }
  if (signedAs.length > 200) return { ok: false, reason: 'Your name is too long.' }
  if (form.choice === 'call') return { ok: true, answer: { kind: 'call' }, signedAs }
  if (!options.some((o) => o.id === form.choice)) return { ok: false, reason: 'Choose one.' }
  if (!form.agreed) return { ok: false, reason: 'Tick “I agree in writing”.' }
  return { ok: true, answer: { kind: 'choose', optionId: form.choice, inWriting: true }, signedAs }
}

/** The name to sign with, filled in: "Frau Weiß, Lindenhof Grundbesitz GmbH". */
export function signature(personName: string | null, company: string | null): string {
  return [personName?.trim(), company?.trim()].filter(Boolean).join(', ')
}

/** The greeting at the top of home, by the hour in Berlin, as the design has it. */
export function greeting(now: Date, personName: string | null): string {
  const hour = Number(hourIn.format(now))
  const hello = hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Guten Tag' : 'Guten Abend'
  return personName ? `${hello}, ${personName}` : hello
}

/** The month the numbers are for ("November"), and the day to ask owner_month() for (YYYY-MM-DD in Berlin). */
export function monthOf(now: Date): { name: string; day: string } {
  return { name: monthName.format(now), day: now.toLocaleDateString('sv-SE', { timeZone: TZ }) }
}

/** Under the repairs number: "within budget", or how many needed the owner's OK. */
export function repairsNote(month: Pick<OwnerMonth, 'repairs' | 'repairs_needing_ok'>): string {
  if (month.repairs_needing_ok === 0) return 'within budget'
  return `${month.repairs_needing_ok} needed your OK`
}

/** A tel: link for a phone number as people write it ("+49 171 39200 55"). */
export const telHref = (phone: string) => `tel:${phone.replace(/[^+\d]/g, '')}`
