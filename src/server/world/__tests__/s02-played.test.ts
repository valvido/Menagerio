import { afterAll, expect, it } from 'vitest'
import { scriptedModel } from '../../agent/index.ts'
import { createCasework } from '../../casework/index.ts'
import { DANIEL, query } from '../../casework/__tests__/fixtures.ts'
import { fixedClock } from '../../clock/index.ts'
import { doorTools } from '../../doors/index.ts'
import { memoryLockStore, simulatedLocks } from '../../locks/index.ts'
import { createPg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createWorld, databaseFacts } from '../index.ts'

// S02 played by the world player into the real casework with the scripted
// agent and the door tools, against the local database (rolled back).

const root = createPg()
afterAll(() => root.end())

it('S02 played through the night: the battery job at 18:30, the backup key at 23:47, Daniel asks again at 00:15', () =>
  rolledBack(root, async (pg) => {
    const clock = fixedClock()
    const locks = simulatedLocks({
      store: memoryLockStore([
        { lockId: 'sml-a8eb8ee4c426', name: 'Lindenhof 11', kind: 'smart_lock', online: true, battery: 9, lastSeenAt: null },
        { lockId: 'sml-66f47d830895', name: 'Lindenhof gate', kind: 'pinpad', online: true, battery: null, lastSeenAt: null },
        { lockId: 'sml-32265bcdf9fd', name: 'Lindenhof front building door', kind: 'pinpad', online: true, battery: null, lastSeenAt: null },
      ]),
      clock,
    })
    const casework = createCasework({ pg, model: scriptedModel, tools: doorTools({ locks }) })
    const world = createWorld({ casework, locks, clock, facts: databaseFacts(pg) })

    const played = await world.playUntil(new Date('2026-11-29T00:30:00+01:00'), { situation: 'S02' })
    expect(played.map((p) => [p.id, p.result])).toEqual([
      ['S02-1830-battery', 'played'],
      ['S02-2210-daniel', 'played'],
      ['S02-2341-gate', 'played'],
      ['S02-2344-house-door', 'played'],
      ['S02-2346-unreachable', 'played'],
      ['S02-2347-daniel', 'played'],
      ['S02-2358-daniel', 'skipped'],
      ['S02-0015-daniel', 'played'],
    ])
    const jobs = await query<{ title: string; status: string }>(pg, `select title, status::text from jobs where unit_resource_id = 'unt-04d1cfc2733a' and status <> 'done' order by created_at`)
    expect(jobs).toEqual([
      { title: 'Change lock batteries (5%) · Lindenhof Studio 11', status: 'to_do' },
      { title: 'Backup key must go back · Lindenhof Studio 11', status: 'to_do' },
    ])
    const codes = await query<{ n: number }>(pg, `select count(*)::int as n from messages where reservation_resource_id = $1 and author_kind = 'agent' and body like '%code of the key box is 2580%'`, [DANIEL])
    expect(codes).toEqual([{ n: 2 }])
  }))
