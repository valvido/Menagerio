import { tavily } from '@tavily/core'
import type { Lookup } from '../index.ts'

/** Tavily's web search: a short answer and the pages it came from. */
export function tavilyLookup(apiKey: string): Lookup {
  const client = tavily({ apiKey })
  return {
    name: 'tavily',
    async search(query) {
      // Runs inside casework's transaction (the agent's tools do), so keep it short.
      const res = await client.search(query, { searchDepth: 'basic', maxResults: 5, includeAnswer: true, timeout: 8 })
      return {
        answer: res.answer?.trim() || null,
        findings: res.results.map((r) => ({ title: r.title, url: r.url, snippet: r.content.slice(0, 500) })),
      }
    },
  }
}
