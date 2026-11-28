// The agent's webLookup tool, added to casework through createCasework({ tools }).
// The search runs in the tool's fetch, after the model decided and before
// casework's apply transaction, so nothing is locked while the web answers.
import { z } from 'zod'
import type { AgentContext } from '../../agent/index.ts'
import { ensureCase, note, sayToGuest as say, tool, type Tool } from '../../casework/index.ts'
import type { Lookup, LookupResult } from '../index.ts'
import { scrubQuery } from './scrub.ts'

const CITY_WORDS = /\b(berlin|vienna|wien)\b/i

/** How long a search may take before the agent gives up on it. */
export const LOOKUP_TIMEOUT_MS = 6_000

/** What the guest reads: the answer (or the best snippet) and where it came from. */
export function guestAnswer(result: LookupResult): string | null {
  const first = result.findings[0]
  const text = result.answer ?? first?.snippet
  if (!text) return null
  const body = text.length > 600 ? `${text.slice(0, 599).trimEnd()}…` : text
  return first ? `${body}\n\nSource: ${first.title} (${first.url}). Found on the web, so please double-check before you rely on it.` : body
}

/** The query as it may leave: without personal data (names, booking and door codes…), with the stay's city. Null when nothing is left. */
export function safeQuery(query: string, stay: AgentContext['stay'], secrets: string[] = []): string | null {
  const scrubbed = scrubQuery(query, stay ? [stay.guestName] : [], secrets)
  if (!scrubbed) return null
  return stay && !CITY_WORDS.test(scrubbed) ? `${scrubbed} ${stay.city}` : scrubbed
}

const withTimeout = <T>(promise: Promise<T>, ms: number) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms / 1000} seconds`)), ms)
    promise.then(resolve, reject).finally(() => clearTimeout(timer))
  })

type Found = { query: string | null; result?: LookupResult }

/**
 * webLookup: a web search for what Arbio's data does not answer, logged on the
 * case's timeline. One search per decision. `secrets(reservationId)` gives the
 * stay's door and key box codes, which never leave either.
 */
export function webLookupTool(lookup: Lookup, deps: { secrets?: (reservationId: string) => Promise<string[]>; timeoutMs?: number } = {}): Tool {
  return tool({
    name: 'webLookup',
    description:
      "Look something up on the web that the stay, the Playbook and Arbio's knowledge do not answer: opening hours, the nearest pharmacy or emergency service, a technician company's details, an appliance's manual. " +
      'Never put personal data in the query: no names, phone numbers, emails, booking or door codes; name the street or city instead. ' +
      'With tellGuest the finding is sent to the guest with its source. A web result is never a Playbook rule. One lookup per decision.',
    parameters: z.object({ query: z.string().trim().min(3).max(300), tellGuest: z.boolean().default(true) }),
    whileColleagueHolds: 'run',
    async fetch({ query }, context): Promise<Found> {
      const secrets = context.stay && deps.secrets ? await deps.secrets(context.stay.reservationId) : []
      const q = safeQuery(query, context.stay, secrets)
      if (!q) return { query: null }
      return { query: q, result: await withTimeout(lookup.search(q), deps.timeoutMs ?? LOOKUP_TIMEOUT_MS) }
    },
    async run(ctx, { tellGuest }, fetched) {
      const found = fetched?.ok ? (fetched.value as Found) : null
      await ensureCase(ctx, { title: `Question: ${(found?.query ?? 'web lookup').slice(0, 70)}`, guestTitle: 'Your question', urgency: 'low' })
      if (!fetched) return note(ctx, 'agent_tool_refused', 'Web lookup refused: one lookup per decision', {})
      if (!fetched.ok) {
        await note(ctx, 'web_lookup', 'Web lookup failed', { lookup: lookup.name, error: fetched.error })
        if (tellGuest) await say(ctx, 'Sorry, I could not look that up just now. Please try again in a few minutes.')
        return
      }
      if (!found?.query || !found.result) return note(ctx, 'agent_tool_refused', 'Web lookup refused: the query held nothing but personal data', {})
      const { query: q, result } = found
      await note(ctx, 'web_lookup', `Looked up on the web: "${q}"`, {
        query: q,
        lookup: lookup.name,
        answer: result.answer,
        sources: result.findings.slice(0, 3).map((f) => ({ title: f.title, url: f.url })),
      })
      if (!tellGuest) return
      await say(ctx, guestAnswer(result) ?? 'Sorry, I could not find a reliable answer to that online.')
    },
  })
}
