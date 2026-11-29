// The language seam: what Live assist and the case page need from a language
// model besides the agent's decisions. Translating a call or a chat both ways,
// making a suggestion shorter, rewriting the agent's draft shorter or warmer,
// summing a call up for the case, and briefing the operator on a case. Gemini with GEMINI_API_KEY; a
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

/** One line of a case, oldest first, for the operator's brief. */
export type BriefLine = {
  /** Who said or did it: the guest, the agent, a colleague, an automatic message, or a step on the case. */
  who: 'guest' | 'agent' | 'colleague' | 'system' | 'event'
  text: string
  /** Internal lines never reach the guest. */
  internal: boolean
}

export type CaseForBrief = {
  title: string
  guestName: string
  unit: string | null
  /** Who holds the conversation now: "the agent" or a colleague's name. */
  holder: string
  /** True when the case waits for a person ("Needs you"). */
  needsPerson: boolean
  /** The case's tickets in one line each, e.g. "Repair · in progress · Property Management Berlin · due 12:00". */
  tickets: string[]
  lines: BriefLine[]
}

/** What the operator reads before acting: what happened, what matters, what to do next. */
export type CaseBrief = {
  /** Two or three sentences: the problem, what was tried, where it stands. */
  summary: string
  /** Up to five facts worth knowing (promises made, times, what the guest needs). */
  facts: string[]
  /** One to three things the operator should do now, the first the most urgent. */
  nextSteps: string[]
}

/** How a colleague asks for the agent's draft to change. */
export type Rewrite = 'shorter' | 'warmer'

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
  /**
   * The agent's draft to a guest rewritten `shorter` (same facts and times, fewer words)
   * or `warmer` (kinder, still plain), in the draft's own language. Never throws: when
   * it cannot, the draft as is.
   */
  rewrite(text: string, how: Rewrite): Promise<string>
  /** Two or three sentences for the case's timeline: what the guest needed, what was agreed. Never throws. */
  summarize(call: CallForSummary): Promise<string>
  /** The operator's brief on a case: summary, key facts, next steps, in English. Never throws. */
  brief(c: CaseForBrief): Promise<CaseBrief>
}

/** Gemini with a key, otherwise the phrasebook (which knows `phrases`). */
export function createLanguage(env: NodeJS.ProcessEnv = process.env, phrases: Phrase[] = []): Language {
  const fallback = phrasebookLanguage(phrases)
  return env.GEMINI_API_KEY ? geminiLanguage({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL || 'gemini-3.8-flash', fallback }) : fallback
}
