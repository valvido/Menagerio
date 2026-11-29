import { afterAll, describe, expect, it } from 'vitest'
import { scriptedModel } from '../../agent/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createCasework } from '../index.ts'
import { admin, ANNA, event, query, said } from './fixtures.ts'

// Row times across server instances. The hosted app's clock is frozen
// (CLOCK_FIXED_AT) and Vercel runs several instances, each with its own
// casework and so its own count of row times. Two caseworks on one database
// stand for two instances here; every event carries the same frozen time.

const root = createPg()
afterAll(() => root.end())

const FROZEN = '2026-11-28T10:00:00+01:00'

const conversation = (pg: Pg) =>
  query<{ id: string; author_kind: string; body: string }>(
    pg,
    `select id::text, author_kind::text, body from messages where reservation_resource_id = $1 order by created_at, id`,
    [ANNA],
  )
const timeline = (pg: Pg) =>
  query<{ id: string }>(
    pg,
    `select e.id::text from events e join cases c on c.id = e.case_id where c.reservation_resource_id = $1 order by e.occurred_at, e.id`,
    [ANNA],
  )
const ids = (rows: { id: string }[]) => rows.map((r) => r.id)

describe('row times of one conversation, written by several server instances on a frozen clock', () => {
  it('what a second instance writes comes after what the first one wrote, and so on', () =>
    rolledBack(root, async (pg) => {
      const one = createCasework({ pg, model: scriptedModel })
      const other = createCasework({ pg, model: scriptedModel })

      await one.handle(said(ANNA, 'The heating is off and it is freezing.', FROZEN))
      const first = { messages: await conversation(pg), timeline: await timeline(pg) }
      await other.handle(said(ANNA, 'It is still cold. Is anyone coming?', FROZEN))
      const second = { messages: await conversation(pg), timeline: await timeline(pg) }
      await one.handle(said(ANNA, 'Thank you.', FROZEN))
      const third = { messages: await conversation(pg), timeline: await timeline(pg) }

      // The agent answered the first message, so there is something a new instance could land in front of.
      expect(first.messages.length).toBeGreaterThan(1)
      expect(second.messages.length).toBeGreaterThan(first.messages.length)
      // What was there stays in front, in the same order: every new row sorts after it.
      expect(ids(second.messages).slice(0, first.messages.length)).toEqual(ids(first.messages))
      expect(ids(third.messages).slice(0, second.messages.length)).toEqual(ids(second.messages))
      expect(ids(second.timeline).slice(0, first.timeline.length)).toEqual(ids(first.timeline))
      expect(ids(third.timeline).slice(0, second.timeline.length)).toEqual(ids(second.timeline))
      // The guest's own messages read in the order she sent them.
      expect(third.messages.filter((m) => m.author_kind === 'guest').map((m) => m.body)).toEqual([
        'The heating is off and it is freezing.',
        'It is still cold. Is anyone coming?',
        'Thank you.',
      ])
    }))

  it('a colleague who answers through another instance is the newest message', () =>
    rolledBack(root, async (pg) => {
      const one = createCasework({ pg, model: scriptedModel })
      const other = createCasework({ pg, model: scriptedModel })

      const opened = await one.handle(said(ANNA, 'The heating is off and it is freezing.', FROZEN))
      const caseId = opened.changed.cases[0]
      await other.handle(event(admin(), { type: 'staff.tookOver', caseId }, FROZEN))
      await other.handle(event(admin(), { type: 'staff.said', caseId, text: 'Hi Anna, Aylin here. A technician is on the way.' }, FROZEN))

      const messages = (await conversation(pg)).filter((m) => m.author_kind !== 'system')
      expect(messages.at(-1)).toMatchObject({ author_kind: 'colleague', body: 'Hi Anna, Aylin here. A technician is on the way.' })
    }))
})
