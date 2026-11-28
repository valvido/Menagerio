// Building management (Hausverwaltung): the emergency email Arbio sends when a
// problem is the building's, and the answer the building management gives on
// the reply form, without login. Pure, shared by web and server. Words follow
// GLOSSARY.md.
import { z } from 'zod'
import type { Database } from '../db.types.ts'
import { whenForGuest } from '../time/index.ts'

type DbEnum<N extends keyof Database['public']['Enums']> = Database['public']['Enums'][N]

/** What the building management can answer. The same values as the building_reply_status enum. */
export const REPLY_STATUSES = ['on_it_today', 'planned', 'not_the_building', 'back_on'] as const satisfies readonly DbEnum<'building_reply_status'>[]
export type ReplyStatus = (typeof REPLY_STATUSES)[number]
// Fails to compile when the enum gains a value this list misses.
const everyStatus: Record<DbEnum<'building_reply_status'>, true> = { on_it_today: true, planned: true, not_the_building: true, back_on: true }
void everyStatus

/** The choices on the reply form (design BM-Reply). */
export const REPLY_STATUS_LABEL: Record<ReplyStatus, string> = {
  on_it_today: 'We are on it today',
  planned: 'Planned · date below',
  not_the_building: 'Not the building · check the flat',
  back_on: 'Back on',
}

/** How far ahead an expected time may be. */
export const BACK_ON_MAX_DAYS = 60
/** How long the reply link works after the email was sent. */
export const REPLY_LINK_DAYS = 7

const blankToUndefined = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value)
const optionalText = (max: number) => z.preprocess(blankToUndefined, z.string().trim().max(max).optional())

/** The reply form's body, as the building management sends it. */
export const buildingReplyInputSchema = z.strictObject({
  status: z.enum(REPLY_STATUSES),
  /** When it works again, as they expect it (ISO time with offset). */
  backOn: z.preprocess(blankToUndefined, z.iso.datetime({ offset: true }).optional()),
  company: optionalText(200),
  name: z.string().trim().min(1, 'your name').max(200),
  note: optionalText(2000),
})

export type BuildingReply = {
  status: ReplyStatus
  backOn: string | null
  company: string | null
  name: string
  note: string | null
}

export type ReplyCheck = { ok: true; reply: BuildingReply } | { ok: false; issues: string[] }

/**
 * Checks an answer from the reply form at `now`. Planned work needs the
 * expected time; an expected time lies ahead, at most BACK_ON_MAX_DAYS. "Not
 * the building" and "back on" carry no expected time: one sent anyway is dropped.
 */
export function checkReply(body: unknown, now: Date): ReplyCheck {
  const parsed = buildingReplyInputSchema.safeParse(body)
  if (!parsed.success) return { ok: false, issues: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`) }
  const { status, backOn, company, name, note } = parsed.data
  const timed = status === 'planned' || status === 'on_it_today'
  if (status === 'planned' && !backOn) return { ok: false, issues: ['backOn: planned work needs the expected time'] }
  if (timed && backOn) {
    const at = new Date(backOn).getTime()
    if (at <= now.getTime()) return { ok: false, issues: ['backOn: the expected time has passed'] }
    if (at > now.getTime() + BACK_ON_MAX_DAYS * 86_400_000) return { ok: false, issues: [`backOn: more than ${BACK_ON_MAX_DAYS} days ahead`] }
  }
  return {
    ok: true,
    reply: { status, backOn: timed && backOn ? new Date(backOn).toISOString() : null, company: company ?? null, name, note: note ?? null },
  }
}

// The answer as a line on the cases ---------------------------------------------------

const STATUS_WORDS: Record<ReplyStatus, string> = {
  on_it_today: 'on it today',
  planned: 'planned',
  not_the_building: 'not the building',
  back_on: 'back on',
}
const PREFIX = 'Building management answered: '

/**
 * The answer as colleagues and the agent read it on the case (the text of the
 * partner.reported event), e.g. "Building management answered: planned · back
 * on Monday 30 November at 12:00. Company, name and note are on the building
 * email." Only the status and the expected time, which the form fixes: the
 * free text anyone with the link typed (company, name, note) never reaches the
 * model, so it cannot steer the agent. Colleagues read it on the email.
 * The expected time is said as seen from `now`.
 */
export function answerText(reply: BuildingReply, now: Date): string {
  const when = reply.backOn ? ` · back ${whenForGuest(new Date(reply.backOn), now)}` : ''
  return `${PREFIX}${STATUS_WORDS[reply.status]}${when}. Company, name and note are on the building email.`
}

/** What answerText said: the status and the expected time in words ("on Monday 30 November at 12:00"). Null for any other text. */
export function readAnswer(text: string): { status: ReplyStatus; when: string | null } | null {
  if (!text.startsWith(PREFIX)) return null
  const rest = text.slice(PREFIX.length)
  const status = REPLY_STATUSES.find((s) => rest.startsWith(`${STATUS_WORDS[s]}.`) || rest.startsWith(`${STATUS_WORDS[s]} · back `))
  if (!status) return null
  const when = rest.slice(STATUS_WORDS[status].length).match(/^ · back (.+?)\.(?: |$)/)?.[1] ?? null
  return { status, when }
}

/**
 * What the guests hear about the answer: only what they need, never the
 * company, the name or the note.
 */
export function guestLineFor(answer: { status: ReplyStatus; when: string | null }): string {
  switch (answer.status) {
    case 'on_it_today':
      return answer.when
        ? `Update from the building management: they are repairing it today, and it should work again ${answer.when}. We keep you posted here.`
        : 'Update from the building management: they are repairing it today. We keep you posted here.'
    case 'planned':
      return `Update from the building management: the repair is planned, and it should work again ${answer.when ?? 'soon'}. We keep you posted here.`
    case 'not_the_building':
      return 'Update from the building management: the building itself works, so we are checking your apartment now. We keep you posted here.'
    case 'back_on':
      return 'Update from the building management: it works again in the building. Is everything working again in your apartment?'
  }
}

// The emergency email ----------------------------------------------------------------

const fact = (max: number) => z.string().trim().min(1).max(max)

/** What the email says, in German, as the agent drafts it and Property Management edits it (design BM-Email). */
export const emailFactsSchema = z.strictObject({
  /** The building, as the building management knows it: "Lindenhof, Hinterhaus". */
  place: fact(200),
  /** What is wrong: "Keine Heizung und kein Warmwasser". */
  problem: fact(200),
  since: fact(200),
  /** The flats affected: "Loft 31, Garden Flat 02 (weitere möglich)". */
  flats: fact(500),
  /** What we found: "Heizungsraum verschlossen, Aushang: Arbeiten an der Zentralheizung". */
  found: fact(1000),
  /** Guests at risk: "Familie mit Kleinkind; eine Anreise um 23:30". */
  guests: fact(500),
  /** Our call to their emergency line, if we made one: "Ihre Notrufnummer um 16:30 angerufen: Bandansage". */
  call: z.preprocess(blankToUndefined, z.string().trim().max(500).optional()),
})
export type EmailFacts = z.infer<typeof emailFactsSchema>

/** The labels of the facts, in German as in the email, for the screens that edit them. */
export const FACT_LABEL: Record<keyof EmailFacts, string> = {
  place: 'Haus',
  problem: 'Problem',
  since: 'Seit',
  flats: 'Betroffene Wohnungen',
  found: 'Festgestellt',
  guests: 'Gäste',
  call: 'Unser Anruf bei Ihrer Notrufnummer',
}

/** The subject line: "Notfall: Keine Heizung und kein Warmwasser · Lindenhof, Hinterhaus". */
export const emailSubject = (facts: EmailFacts) => `Notfall: ${facts.problem} · ${facts.place}`

/**
 * The email in German, as plain text. `replyUrl` is the one-time reply link;
 * without it (what is stored after sending) a placeholder stands in its place.
 */
export function composeEmail(input: { facts: EmailFacts; replyUrl?: string; from: string; onCall: string | null }): { subject: string; body: string } {
  const { facts } = input
  const lines = [
    'Sehr geehrte Damen und Herren,',
    '',
    `in Ihrem Haus ${facts.place} gibt es einen Notfall: ${facts.problem}.`,
    '',
    `${FACT_LABEL.since}: ${facts.since}`,
    `${FACT_LABEL.flats}: ${facts.flats}`,
    `${FACT_LABEL.found}: ${facts.found}`,
    `${FACT_LABEL.guests}: ${facts.guests}`,
    '',
    ...(facts.call ? [facts.call, ''] : []),
    'Bitte teilen Sie uns mit einem Klick mit, wann es wieder funktioniert. Wir halten unsere Gäste auf dem Laufenden.',
    `Ihre Antwort, ohne Anmeldung: ${input.replyUrl ?? '[Antwort-Link]'}`,
    ...(input.onCall ? ['', `Ansprechpartner im Bereitschaftsdienst: ${input.onCall}`] : []),
    '',
    'Mit freundlichen Grüßen',
    input.from,
  ]
  return { subject: emailSubject(facts), body: lines.join('\n') }
}

/** A building's name in German, as its Hausverwaltung says it: "Lindenhof, back building" → "Lindenhof, Hinterhaus". */
export function germanPlace(name: string): string {
  return name.replace(/, back building$/i, ', Hinterhaus').replace(/, front building$/i, ', Vorderhaus')
}

/** The flats affected, without the property's name in front: "Loft 31, Garden Flat 02 (weitere möglich)". */
export function flatsLine(unitNames: readonly string[], propertyName: string | null): string {
  const short = [...new Set(unitNames)].map((n) => (propertyName && n.startsWith(`${propertyName} `) ? n.slice(propertyName.length + 1) : n)).sort()
  return `${short.join(', ')} (weitere möglich)`
}
