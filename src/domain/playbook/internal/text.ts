// Reading the data pack's free text: untyped JSON fields, markdown, German dates.

export const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
export const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')

const MONTH = String.raw`(?:jan|feb|mar|mär|apr|may|mai|jun|jul|aug|sep|sept|oct|okt|nov|dec|dez)[a-zä]*\.?`
/** Words after which a number is a code, also a short or a year-like one ("code 372", "code 1937"). */
const CODE_WORD = new RegExp(String.raw`(?:codes?|pin|key ?box(?:es)?|keybox|lockbox|kombination|schlüsselkasten|schlüsselbox|türcode)[^\n]{0,40}$`, 'i')
const AFTER_MONTH = new RegExp(String.raw`${MONTH}\s*$`, 'i')
const UNIT_NEXT = /^\s?(?:EUR|€|Mbit|bar|kg|km|m\b|l\b|W\b|%|Uhr|x\b)/
/** A phone number: a group starting with + or 0, then more groups. Its digits are not codes. Set aside as \uE000n\uE000 (a private-use character) while the rest is hidden. */
const PHONE = /(?:\+\d{1,3}|(?<![\d.,:/-])0\d{1,4})(?:[ /-]\d{2,}){1,5}/g
/** What may follow "password" before the password itself. */
const PASSWORD = /\b(passwor[dt]|kennwort|pwd?)\b((?:\s*[:=]\s*|\s+(?:is|ist|lautet)\b\s*:?\s*)+)(\S+)/gi
const looksLikePassword = (token: string) => /\d/.test(token) || (token.length >= 6 && /[A-ZÄÖÜ\W]/.test(token.replace(/[.,;!?]+$/, '')))

/**
 * Door and key box codes never leave the door tools, so the brain hides them.
 * It hides by default: every run of four to eight digits is a code unless it
 * is clearly something else (part of a date, a time, a price or a phone
 * number, a year, an amount with a unit, part of a model name). After a word
 * like code, PIN or key box, a three digit or year-like number is hidden too.
 * A password a note spells out is hidden; "the password is in the check-in
 * guide" stays readable.
 */
export function hideSecrets(text: string): string {
  const phones: string[] = []
  const kept = text
    .replace(PHONE, (phone) => `\uE000${phones.push(phone) - 1}\uE000`)
    .replace(PASSWORD, (all, word: string, between: string, token: string) => (looksLikePassword(token) ? `${word}${between}[hidden]${token.match(/[.,;!?]+$/)?.[0] ?? ''}` : all))
  const hidden = kept.replace(/(?<![\d\uE000])\d{3,8}(?!\d)#?/g, (run, at: number, whole: string) => {
    if (run.endsWith('#')) return '[code]'
    const before = whole.slice(Math.max(0, at - 60), at)
    const next = whole.slice(at + run.length, at + run.length + 8)
    const prev = before.at(-1) ?? ''
    if (/\uE000$/.test(next.slice(0, 1)) || prev === '\uE000') return run
    // 28.11.2026, 10/2026, 4.380,00, 2026-1187: part of a date, a price or a reference.
    if (/\d[.,:/-]$/.test(before) || /^[.,:/-]\d/.test(next)) return run
    // P2422H, KB12: part of a name.
    if (/[\p{L}]/u.test(prev) || /^[\p{L}]/u.test(next)) return run
    const afterCodeWord = CODE_WORD.test(before)
    // "FRITZ!Box 5590 Fiber": a number between two capitalised words is a model, unless a code word comes before it.
    if (!afterCodeWord && /\p{Lu}[\p{L}!]*\s$/u.test(before) && /^\s\p{Lu}/u.test(next)) return run
    const yearLike = run.length === 4 && /^(19|20)\d\d$/.test(run)
    if (yearLike) return afterCodeWord && !AFTER_MONTH.test(before) ? '[code]' : run
    if (UNIT_NEXT.test(next)) return run
    if (run.length === 3) return afterCodeWord ? '[code]' : run
    return '[code]'
  })
  return hidden.replace(/\uE000(\d+)\uE000/g, (_, i: string) => phones[Number(i)])
}

/** Markdown from the knowledge entries as plain text on few lines. */
export function plain(markdown: string): string {
  return markdown
    .replace(/^#+\s*/gm, '')
    .replace(/\*\*/g, '')
    .replace(/\n{2,}/g, '\n')
    .trim()
}

export const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text)

/** Lower case, "straße/strasse/str." as "str", punctuation as spaces: for finding a place named in an email. */
export function norm(text: string): string {
  return text
    .toLowerCase()
    .replace(/stra(ß|ss)e|str\./g, 'str')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

const pad = (n: string) => n.padStart(2, '0')

/** Every "28.11.2026" in a text, as ISO days. */
export function germanDates(text: string): string[] {
  return [...text.matchAll(/(?<!\d)(\d{1,2})\.(\d{1,2})\.(\d{4})(?!\d)/g)].map(([, d, m, y]) => `${y}-${pad(m)}-${pad(d)}`)
}

/** "12 Jun 2025" from an ISO date or time. */
export function day(iso: string): string {
  // A time with an offset is shown as the day it is in Berlin and Vienna, whatever offset the database hands it over in.
  const local = iso.length > 10 && !Number.isNaN(Date.parse(iso)) ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date(iso)) : iso
  const [y, m, d] = local.slice(0, 10).split('-')
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1]
  return month ? `${Number(d)} ${month} ${y}` : iso
}

/** Whether `a` is later than `b`. Times are compared as moments (the database returns UTC, notes keep +01:00), days as days. */
export function isAfter(a: string, b: string): boolean {
  const [ta, tb] = [Date.parse(a), Date.parse(b)]
  return Number.isNaN(ta) || Number.isNaN(tb) ? a > b : ta > tb
}
