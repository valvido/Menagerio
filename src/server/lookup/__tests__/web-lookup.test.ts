import { afterAll, describe, expect, it } from 'vitest'
import { scriptedModel, type AgentModel, type ToolCall } from '../../agent/index.ts'
import { createCasework } from '../../casework/index.ts'
import { ANNA, admin, event, openDrafts, said } from '../../casework/__tests__/fixtures.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { fixedLookup, guestAnswer, webLookupTool, type Lookup } from '../index.ts'

// The agent's webLookup tool through casework, against the local database, rolled back.

const root = createPg()
afterAll(() => root.end())

const proposing = (...calls: ToolCall[]): AgentModel => ({ name: 'fixed', decide: async () => calls })
const call = (name: string, args: Record<string, unknown> = {}): ToolCall => ({ name, args })

/** A lookup that remembers each query it was sent. */
const recording = (answer: Awaited<ReturnType<Lookup['search']>>) => {
  const queries: string[] = []
  const lookup: Lookup = { name: 'recording', search: async (q) => (queries.push(q), answer) }
  return { lookup, queries }
}
const failing: Lookup = { name: 'failing', search: async () => Promise.reject(new Error('timed out after 8 seconds')) }

const lookups = (pg: Pg, caseId: string) =>
  pg.transaction(
    async (tx) => (await tx`select kind, summary, data from events where case_id = ${caseId} and kind in ('web_lookup', 'agent_tool_refused') order by id`) as unknown as {
      kind: string
      summary: string
      data: Record<string, unknown>
    }[],
  )

const FOUND = { answer: 'Open until 22:00.', findings: [{ title: 'Apotheke am Markt', url: 'https://example.org/a', snippet: 'Hours' }] }

describe('the agent looks things up on the web', () => {
  it('a guest asking for a pharmacy gets the finding with its source, and the lookup is on the timeline', () =>
    rolledBack(root, async (pg) => {
      const casework = createCasework({ pg, model: scriptedModel, tools: [webLookupTool(fixedLookup)] })
      const outcome = await casework.handle(said(ANNA, 'Is there a pharmacy open nearby?'))
      const caseId = outcome.changed.cases[0]
      const [logged] = await lookups(pg, caseId)
      expect({
        replies: outcome.replies.map((r) => r.text),
        logged: { kind: logged.kind, query: logged.data.query, lookup: logged.data.lookup, sources: logged.data.sources },
      }).toEqual({
        replies: [expect.stringMatching(/look that up/), guestAnswer(await fixedLookup.search('pharmacy'))],
        logged: { kind: 'web_lookup', query: 'pharmacy open now nearby Berlin', lookup: 'fixed', sources: [{ title: 'Pharmacy on duty (sample finding)', url: 'https://example.org/pharmacy-on-duty' }] },
      })
    }))

  it("the guest's name, phone and booking code never reach the web", () =>
    rolledBack(root, async (pg) => {
      const { lookup, queries } = recording(FOUND)
      const model = proposing(call('webLookup', { query: 'pharmacy for Anna Zielińska +48 601 234 567 HMQX4F7T2K near Lindenhof', tellGuest: false }))
      await createCasework({ pg, model, tools: [webLookupTool(lookup)] }).handle(said(ANNA, 'Where is a pharmacy?'))
      expect(queries).toEqual(['pharmacy for near Lindenhof Berlin'])
    }))

  it('a query of nothing but personal data is refused and sent nowhere', () =>
    rolledBack(root, async (pg) => {
      const { lookup, queries } = recording(FOUND)
      const model = proposing(call('webLookup', { query: 'Anna Zielińska', tellGuest: true }))
      const outcome = await createCasework({ pg, model, tools: [webLookupTool(lookup)] }).handle(said(ANNA, 'Who am I?'))
      expect({ queries, replies: outcome.replies, logged: (await lookups(pg, outcome.changed.cases[0])).map((e) => e.kind) }).toEqual({
        queries: [],
        replies: [],
        logged: ['agent_tool_refused'],
      })
    }))

  it('when the service fails, the guest hears so and the failure is on the timeline', () =>
    rolledBack(root, async (pg) => {
      const model = proposing(call('webLookup', { query: 'supermarket opening hours today' }))
      const outcome = await createCasework({ pg, model, tools: [webLookupTool(failing)] }).handle(said(ANNA, 'Is the supermarket open?'))
      const [logged] = await lookups(pg, outcome.changed.cases[0])
      expect({ replies: outcome.replies.length, kind: logged.kind, error: logged.data.error }).toEqual({ replies: 1, kind: 'web_lookup', error: 'timed out after 8 seconds' })
    }))

  it('while a colleague holds the conversation, the finding becomes a draft for them', () =>
    rolledBack(root, async (pg) => {
      const opened = await createCasework({ pg, model: scriptedModel }).handle(said(ANNA, 'The heating is off.'))
      const caseId = opened.changed.cases[0]
      const casework = createCasework({ pg, model: proposing(call('webLookup', { query: 'pharmacy open now' })), tools: [webLookupTool(recording(FOUND).lookup)] })
      await casework.handle(event(admin(), { type: 'staff.tookOver', caseId }))
      const outcome = await casework.handle(said(ANNA, 'Also, where is a pharmacy?'))
      expect({ replies: outcome.replies, drafts: (await openDrafts(pg, caseId)).map((d) => d.body) }).toEqual({ replies: [], drafts: [guestAnswer(FOUND)] })
    }))
})

describe('the search runs outside casework\'s transactions', () => {
  /** A Pg that counts the transactions open right now. */
  const counting = (pg: Pg) => {
    let open = 0
    const wrapped: Pg = {
      transaction: async (fn) => {
        open++
        try {
          return await pg.transaction(fn)
        } finally {
          open--
        }
      },
      end: async () => {},
    }
    return { pg: wrapped, open: () => open }
  }

  it('nothing is locked while the web answers', () =>
    rolledBack(root, async (pg) => {
      const db = counting(pg)
      const openDuringSearch: number[] = []
      const lookup: Lookup = { name: 'watching', search: async () => (openDuringSearch.push(db.open()), FOUND) }
      await createCasework({ pg: db.pg, model: proposing(call('webLookup', { query: 'pharmacy open now' })), tools: [webLookupTool(lookup)] }).handle(said(ANNA, 'Pharmacy?'))
      expect(openDuringSearch).toEqual([0])
    }))

  it('one lookup per decision: a second call is refused and searches nothing', () =>
    rolledBack(root, async (pg) => {
      const { lookup, queries } = recording(FOUND)
      const model = proposing(call('webLookup', { query: 'pharmacy open now', tellGuest: false }), call('webLookup', { query: 'supermarket open now', tellGuest: false }))
      const outcome = await createCasework({ pg, model, tools: [webLookupTool(lookup)] }).handle(said(ANNA, 'Pharmacy and supermarket?'))
      expect({ queries, logged: (await lookups(pg, outcome.changed.cases[0])).map((e) => e.kind) }).toEqual({
        queries: ['pharmacy open now Berlin'],
        logged: ['web_lookup', 'agent_tool_refused'],
      })
    }))

  it('a search that hangs gives up after the timeout', () =>
    rolledBack(root, async (pg) => {
      const hanging: Lookup = { name: 'hanging', search: () => new Promise(() => {}) }
      const model = proposing(call('webLookup', { query: 'pharmacy open now' }))
      const outcome = await createCasework({ pg, model, tools: [webLookupTool(hanging, { timeoutMs: 20 })] }).handle(said(ANNA, 'Pharmacy?'))
      const [logged] = await lookups(pg, outcome.changed.cases[0])
      expect({ replies: outcome.replies.length, error: logged.data.error }).toEqual({ replies: 1, error: 'timed out after 0.02 seconds' })
    }))

  it("the stay's door codes never reach the web", () =>
    rolledBack(root, async (pg) => {
      const { lookup, queries } = recording(FOUND)
      const model = proposing(call('webLookup', { query: 'smart lock 948688 not working, key box code 2580', tellGuest: false }))
      await createCasework({ pg, model, tools: [webLookupTool(lookup, { secrets: async () => ['948688'] })] }).handle(said(ANNA, 'The lock?'))
      expect(queries).toEqual(['smart lock not working, key box Berlin'])
    }))
})

describe('what the guest reads', () => {
  it.each([
    ['the answer, with its source and a caution', FOUND, 'Open until 22:00.\n\nSource: Apotheke am Markt (https://example.org/a). Found on the web, so please double-check before you rely on it.'],
    ['the best snippet when there is no answer', { answer: null, findings: FOUND.findings }, 'Hours\n\nSource: Apotheke am Markt (https://example.org/a). Found on the web, so please double-check before you rely on it.'],
    ['nothing when nothing was found', { answer: null, findings: [] }, null],
  ])('%s', (_, result, expected) => {
    expect(guestAnswer(result)).toBe(expected)
  })
})
