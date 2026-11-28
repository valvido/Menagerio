// Reading the data pack's free text: untyped JSON fields, markdown, German dates.

export const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
export const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')

/**
 * Door and key box codes never leave the door tools, so the brain hides them:
 * digits that end in "#" (keypad codes, "4471#"), the first number after the
 * word code, PIN or key box ("code 2580"), and a password a note spells out.
 * Knowledge is full of other numbers that must stay readable: years ("boiler
 * from 2009"), phone numbers, prices, dates.
 */
export function hideSecrets(text: string): string {
  return text
    .replace(/(passwor[dt]|kennwort)(\s*:\s*|\s+)\S+/gi, '$1: [hidden]')
    .replace(/(?<!\d)\d{4,8}#/g, '[code]')
    .replace(/((?:code|pin|key ?box|schlüsselbox)(?![\p{L}])[^.\n\d]{0,30}?)(?<!\d)\d{4,8}(?![\d\-:/]|[.,]\d)/giu, '$1[code]')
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

/** "12 Jun 2025" from an ISO date or time; the day as written, whatever the reader's time zone. */
export function day(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-')
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1]
  return month ? `${Number(d)} ${month} ${y}` : iso
}
