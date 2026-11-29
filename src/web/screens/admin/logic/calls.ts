// Live assist's decisions, without React: which call the screen shows, whether
// the sidebar shows a call is on, and how the transcript reads. The shapes
// mirror the calls and call_lines tables and GET /api/calls/:id/assist.

export type CallStatus = 'ringing' | 'live' | 'ended'
export type CallRow = {
  id: string
  case_id: string
  reservation_resource_id: string
  status: CallStatus
  colleague_id: string | null
  guest_language: string
  rang_at: string
  answered_at: string | null
  ended_at: string | null
  summary: string | null
  /** The night phone, for a call that rang at night (package 16). */
  routed_to_id?: string | null
  /** direct: voice to voice, browser to browser. relayed: transcribed, translated, spoken by the agent. */
  voice_mode?: 'direct' | 'relayed'
  /** Where the two browsers meet; set once answered. */
  room?: string | null
}
export type CallLineRow = { id: string; call_id: string; speaker: 'guest' | 'colleague'; said: string; english: string | null; for_guest: string | null; at: string }

/**
 * The call Live assist opens: the one asked for by id, else the call you are
 * on, else the call ringing longest. Another colleague's live call is not
 * offered: they are on it. Null when there is none.
 */
export function callToShow(calls: readonly CallRow[], me: string, id?: string): CallRow | null {
  if (id) return calls.find((c) => c.id === id) ?? null
  const mine = calls.find((c) => c.status === 'live' && c.colleague_id === me)
  if (mine) return mine
  const ringing = calls.filter((c) => c.status === 'ringing').sort((a, b) => a.rang_at.localeCompare(b.rang_at))
  return ringing[0] ?? null
}

/** The sidebar's dot: a call rings for anyone, or you are on one. */
export const callIsOn = (calls: readonly CallRow[], me: string) =>
  calls.some((c) => c.status === 'ringing' || (c.status === 'live' && c.colleague_id === me))

export type TranscriptLine = { id: string; who: string; mine: boolean; text: string; original: string | null; translating: boolean }

/**
 * The transcript in English, oldest first: the guest's lines translated (her
 * own words below, when they differ), yours as you said them.
 */
export function transcript(lines: readonly CallLineRow[], guestFirstName: string): TranscriptLine[] {
  return [...lines]
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
    .map((l) => {
      const english = l.english ?? l.said
      return {
        id: l.id,
        who: l.speaker === 'guest' ? guestFirstName : 'You',
        mine: l.speaker === 'colleague',
        text: english,
        original: l.speaker === 'guest' && l.english !== null && l.english !== l.said ? l.said : null,
        translating: l.speaker === 'guest' && l.english === null,
      }
    })
}

const LANGUAGES: Record<string, string> = { en: 'English', de: 'German', pl: 'Polish', it: 'Italian', fr: 'French', es: 'Spanish', nl: 'Dutch', pt: 'Portuguese' }

/** "Italian" for "it"; the code in capitals for a language without a name here. */
export const languageName = (code: string): string => LANGUAGES[code] ?? code.toUpperCase()

/** "Polish → English", or "English" when the guest speaks English. */
export function languageLine(code: string): string {
  return code === 'en' ? 'English' : `${languageName(code)} → English`
}

/** A call's length as m:ss (or h:mm:ss). */
export function callLength(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}
