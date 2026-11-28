// The language adapter without a model: it knows the sentences of the
// scripted demo call by heart, and leaves everything else as it is (English).
// Used in tests and whenever no GEMINI_API_KEY is set.
import type { CallForSummary, Language, Rewrite } from '../index.ts'

/** A sentence in the guest's language and in English. */
export type Phrase = { language: string; said: string; english: string }

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()

/** The first sentence, at most `max` characters. */
export function firstSentence(text: string, max = 140): string {
  const line = text.replace(/\s+/g, ' ').trim()
  const sentence = line.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? line
  return sentence.length <= max ? sentence : `${sentence.slice(0, max - 1).trimEnd()}…`
}

const LANGUAGE_NAMES: Record<string, string> = { en: 'English', de: 'German', pl: 'Polish', it: 'Italian', fr: 'French', es: 'Spanish' }
export const languageName = (code: string) => LANGUAGE_NAMES[code] ?? code

export function summaryWithoutModel(call: CallForSummary): string {
  const guest = call.guestName.split(/\s+/)[0]
  const colleague = call.colleagueName.split(/\s+/)[0]
  const lastGuest = [...call.lines].reverse().find((l) => l.speaker === 'guest')
  const lastColleague = [...call.lines].reverse().find((l) => l.speaker === 'colleague')
  return [
    `${colleague} talked with ${guest} for ${call.minutes} min${call.guestLanguage === 'en' ? '' : `, in ${languageName(call.guestLanguage)}`}.`,
    lastGuest ? `${guest}: "${firstSentence(lastGuest.english)}"` : `${guest} said nothing.`,
    lastColleague ? `${colleague}: "${firstSentence(lastColleague.english)}"` : '',
  ]
    .filter(Boolean)
    .join(' ')
}

const WARM_OPENING = 'I am sorry for the trouble, and thank you for your patience.'

/** A draft rewritten without a model: shorter keeps the first sentence, warmer opens with an apology. */
export function rewriteWithoutModel(text: string, how: Rewrite): string {
  const line = text.replace(/\s+/g, ' ').trim()
  if (how === 'shorter') return firstSentence(line, 400)
  return line.toLowerCase().startsWith(WARM_OPENING.toLowerCase()) ? line : `${WARM_OPENING} ${line}`
}

export function phrasebookLanguage(phrases: Phrase[]): Language {
  return {
    name: 'phrasebook',
    async translate(text, to) {
      const n = norm(text)
      const known = phrases.find((p) => norm(p.said) === n || norm(p.english) === n)
      if (!known) return { text, from: 'en' }
      const from = norm(known.said) === n ? known.language : 'en'
      return { text: to === known.language ? known.said : to === 'en' ? known.english : text, from }
    },
    shorten: async (text) => firstSentence(text),
    rewrite: async (text, how) => rewriteWithoutModel(text, how),
    summarize: async (call) => summaryWithoutModel(call),
  }
}
