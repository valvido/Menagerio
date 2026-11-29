// What the case page sends for the operator's brief (src/server/routes/language.ts,
// POST /language/brief): the case's lines in time order, its tickets, who holds it.
// Pure, no React.
import type { TimelineItem } from './timeline'

export type BriefLine = { who: 'guest' | 'agent' | 'colleague' | 'system' | 'event'; text: string; internal: boolean }

export type BriefInput = {
  title: string
  guestName: string
  unit: string | null
  holder: string
  needsPerson: boolean
  tickets: string[]
  lines: BriefLine[]
}

/** The server takes at most this many lines; older ones are left out. */
export const BRIEF_LINES = 80
const MAX_TEXT = 2000

const clip = (s: string) => (s.length <= MAX_TEXT ? s : `${s.slice(0, MAX_TEXT - 1)}…`)

/**
 * The brief's input from the case's timeline. Agent drafts are left out: an
 * open or dismissed one never reached the guest, and a sent one shows again as
 * the message really sent. Empty lines too. Only the newest BRIEF_LINES lines go.
 */
export function briefInput(c: Omit<BriefInput, 'lines'>, timeline: readonly TimelineItem[]): BriefInput {
  const lines: BriefLine[] = []
  for (const item of timeline) {
    const text = (item.type === 'message' ? item.body : item.summary).trim()
    if (!text) continue
    if (item.type === 'message' && item.draft) continue
    lines.push({ who: item.type === 'message' ? item.from : 'event', text: clip(text), internal: item.internal })
  }
  return { ...c, guestName: c.guestName.trim() || 'Unverified contact', lines: lines.slice(-BRIEF_LINES) }
}

/** A key that changes when the brief would: a new line, or the holder or tickets changing. */
export function briefKey(input: BriefInput): string {
  const last = input.lines[input.lines.length - 1]
  return [input.lines.length, last?.text.slice(0, 40), input.holder, input.needsPerson, ...input.tickets].join('|')
}
