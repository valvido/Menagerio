import { useState } from 'react'
import type { MessageRow } from './chat.ts'
import { suggestPerson, type EscalationEvent, type PersonReason } from './escalation.ts'

/** What the guest says when they tap "Talk to a person": the agent hands the case to Guest Communication. */
export const ASK_FOR_PERSON = 'I’d like to talk to a person, please.'

/**
 * "Talk to a person", offered once the conversation since `since` is not going
 * well, and kept for the rest of the conversation. `asked` once the guest tapped it.
 */
export function usePersonOffer(messages: readonly MessageRow[], events: readonly EscalationEvent[], since?: string) {
  const reason = suggestPerson(messages, events, since)
  const [kept, setKept] = useState<PersonReason | null>(null)
  const [asked, setAsked] = useState(false)
  // Derived state, set while rendering: it only ever goes from hidden to shown.
  if (reason && !kept) setKept(reason)
  // A colleague who joined is the person: nothing more to offer.
  const from = since ? Date.parse(since) : -Infinity
  const colleagueHere = messages.some((m) => m.author_kind === 'colleague' && m.visibility === 'guest' && Date.parse(m.created_at) >= from)
  return { offer: !asked && !colleagueHere && (kept ?? reason) !== null, reason: kept ?? reason, asked, markAsked: () => setAsked(true) }
}
