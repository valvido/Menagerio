// The lookup seam: web searches for what Arbio's data does not say (opening
// hours, the nearest pharmacy, a technician's company). Real adapter: Tavily,
// when TAVILY_API_KEY is set. Fake: fixed findings, for tests and keyless demos.
import { fixedLookup } from './internal/fixed.ts'
import { tavilyLookup } from './internal/tavily.ts'
import type { Pg } from '../postgres/index.ts'

export { fixedLookup } from './internal/fixed.ts'
export { scrubQuery } from './internal/scrub.ts'

/** One page that supports the answer. */
export type Finding = { title: string; url: string; snippet: string }

/** A short answer when the source gives one, and the pages it came from. Never a Playbook rule. */
export type LookupResult = { answer: string | null; findings: Finding[] }

export type Lookup = {
  name: string
  /**
   * Searches the web. The query must hold no personal data (see scrubQuery).
   * Throws when the service fails or times out (about 6 seconds).
   */
  search(query: string): Promise<LookupResult>
}

/** Tavily with a key, the fixed findings without. */
export function createLookup(env: NodeJS.ProcessEnv = process.env): Lookup {
  return env.TAVILY_API_KEY ? tavilyLookup(env.TAVILY_API_KEY) : fixedLookup
}

export { webLookupTool, guestAnswer, safeQuery, LOOKUP_TIMEOUT_MS } from './internal/tool.ts'

/** The stay's door codes (its access codes), which a web query must never carry. A short read. */
export function stayCodes(pg: Pg) {
  return (reservationId: string) =>
    pg.transaction(async (tx) =>
      (await tx<{ code: string | null }[]>`select doc ->> 'code' as code from access_codes where reservation_resource_id = ${reservationId}`)
        .map((r) => r.code)
        .filter((c): c is string => Boolean(c)),
    )
}
