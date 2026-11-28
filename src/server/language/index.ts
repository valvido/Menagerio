// The language seam: what Live assist needs from a language model besides the
// agent's decisions. Translating a call both ways, making a suggestion
// shorter, and summing a call up for the case. Gemini with GEMINI_API_KEY; a
// phrasebook without one, which knows the scripted demo call and passes
// everything else through unchanged.
import { geminiLanguage } from './internal/gemini.ts'
import { phrasebookLanguage, type Phrase } from './internal/phrasebook.ts'

export { phrasebookLanguage, type Phrase } from './internal/phrasebook.ts'
export { ANNA_CALL, SCRIPTED_PHRASES } from './internal/scripted-phrases.ts'

/** One line of a call, for its summary. */
export type SummaryLine = { speaker: 'guest' | 'colleague'; english: string }

export type CallForSummary = {
  guestName: string
  colleagueName: string
  /** The guest's language, ISO 639-1 (e.g. "pl"). */
  guestLanguage: string
  minutes: number
  lines: SummaryLine[]
}

export type Translation = {
  text: string
  /** The language `text` was in before, ISO 639-1; "en" when it was English or could not be told. */
  from: string
}

export type Language = {
  readonly name: string
  /** `text` in the language `to` (ISO 639-1). Never throws: when it cannot translate, the text as is. */
  translate(text: string, to: string): Promise<Translation>
  /** One shorter sentence that says the same, for a colleague to say. Never throws. */
  shorten(text: string): Promise<string>
  /** Two or three sentences for the case's timeline: what the guest needed, what was agreed. Never throws. */
  summarize(call: CallForSummary): Promise<string>
}

/** Gemini with a key, otherwise the phrasebook (which knows `phrases`). */
export function createLanguage(env: NodeJS.ProcessEnv = process.env, phrases: Phrase[] = []): Language {
  const fallback = phrasebookLanguage(phrases)
  return env.GEMINI_API_KEY ? geminiLanguage({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL || 'gemini-3.8-flash', fallback }) : fallback
}
