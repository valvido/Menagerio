// The agent's webLookup tool, added to casework through createCasework({ tools }).
import { z } from 'zod'
import { ensureCase, note, sayToGuest as say, tool, type Tool } from '../../casework/index.ts'
import type { Lookup, LookupResult } from '../index.ts'
import { scrubQuery } from './scrub.ts'

const CITY_WORDS = /\b(berlin|vienna|wien)\b/i

/** What the guest reads: the answer (or the best snippet) and where it came from. */
export function guestAnswer(result: LookupResult): string | null {
  const first = result.findings[0]
  const text = result.answer ?? first?.snippet
  if (!text) return null
  const body = text.length > 600 ? `${text.slice(0, 599).trimEnd()}…` : text
  return first ? `${body}\n\nSource: ${first.title} (${first.url}). Found on the web, so please double-check before you rely on it.` : body
}

/** webLookup: a web search for what Arbio's data does not answer, logged on the case's timeline. */
export function webLookupTool(lookup: Lookup): Tool {
  return tool({
    name: 'webLookup',
    description:
      "Look something up on the web that the stay, the Playbook and Arbio's knowledge do not answer: opening hours, the nearest pharmacy or emergency service, a technician company's details, an appliance's manual. " +
      'Never put personal data in the query: no names, phone numbers, emails or booking codes; name the street or city instead. ' +
      'With tellGuest the finding is sent to the guest with its source. A web result is never a Playbook rule.',
    parameters: z.object({ query: z.string().trim().min(3).max(300), tellGuest: z.boolean().default(true) }),
    whileColleagueHolds: 'run',
    async run(ctx, { query, tellGuest }) {
      const stay = ctx.session.stay
      const scrubbed = scrubQuery(query, stay ? [stay.guestName] : [])
      await ensureCase(ctx, { title: `Question: ${(scrubbed ?? 'web lookup').slice(0, 70)}`, guestTitle: 'Your question', urgency: 'low' })
      if (!scrubbed) return note(ctx, 'agent_tool_refused', 'Web lookup refused: the query held nothing but personal data', {})
      const q = stay && !CITY_WORDS.test(scrubbed) ? `${scrubbed} ${stay.city}` : scrubbed

      let result: LookupResult
      try {
        result = await lookup.search(q)
      } catch (error) {
        await note(ctx, 'web_lookup', `Web lookup failed: "${q}"`, { query: q, lookup: lookup.name, error: String(error instanceof Error ? error.message : error).slice(0, 300) })
        if (tellGuest) await say(ctx, 'Sorry, I could not look that up just now. Please try again in a few minutes.')
        return
      }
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
