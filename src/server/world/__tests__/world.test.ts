import { describe, expect, it } from 'vitest'
import type { CaseEvent, CaseOutcome } from '../../../domain/events/index.ts'
import { fixedClock, SNAPSHOT } from '../../clock/index.ts'
import { memoryLockStore, simulatedLocks, type LockStatus } from '../../locks/index.ts'
import { createWorld, type Condition, type SeededDay, type WorldFacts, type WorldRow } from '../index.ts'

// The world player with casework, the locks and the database's answers
// standing in: what it sends, in which order, at which time.

const STUDIO_11_LOCK = 'sml-a8eb8ee4c426'

function setup(options: { holds?: Partial<Record<Condition, boolean>>; script?: WorldRow[]; withCase?: boolean; day?: SeededDay; pause?: () => Promise<void> } = {}) {
  const clock = fixedClock(SNAPSHOT)
  const locks = simulatedLocks({
    store: memoryLockStore([
      { lockId: STUDIO_11_LOCK, name: 'Lindenhof 11', kind: 'smart_lock', online: true, battery: 9, lastSeenAt: null },
      { lockId: 'sml-66f47d830895', name: 'Lindenhof gate', kind: 'pinpad', online: true, battery: null, lastSeenAt: null },
      { lockId: 'sml-32265bcdf9fd', name: 'Lindenhof front building door', kind: 'pinpad', online: true, battery: null, lastSeenAt: null },
    ]),
    clock,
  })
  const sent: { event: CaseEvent; clock: string; lock: LockStatus | null }[] = []
  const casework = {
    async handle(event: CaseEvent): Promise<CaseOutcome> {
      sent.push({ event, clock: clock.now().toISOString(), lock: event.type === 'device.reported' ? await locks.status(event.lockId) : null })
      return { eventId: event.id, repeated: false, replies: [], drafts: [], handedToPerson: [], changed: { cases: [], jobs: [] } }
    },
  }
  const facts: WorldFacts = {
    target: async () => (options.withCase === false ? { caseId: null, jobId: null } : { caseId: 'C-1', jobId: 'J-1' }),
    holds: async (condition) => options.holds?.[condition] ?? false,
  }
  const world = createWorld({ casework, locks, clock, facts, ...(options.script ? { script: options.script } : {}), ...(options.day ? { day: options.day } : {}), ...(options.pause ? { pause: options.pause } : {}) })
  return { world, sent, clock, locks }
}

const berlin = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
const SAT_2346 = new Date('2026-11-28T23:46:00+01:00')

describe('playing the situations', () => {
  it('next plays the rows in time order across both situations, moving the clock to each', async () => {
    const { world, sent } = setup()
    const first = await world.next()
    const second = await world.next()
    expect({
      played: [first?.id, second?.id],
      at: sent.map((s) => [s.event.id, berlin(s.event.at), berlin(s.clock)]),
    }).toEqual({
      played: ['S01-1020-anna', 'S01-1140-kowalczyk'],
      at: [['world:S01-1020-anna', 'Sat 10:20', 'Sat 10:20']],
    })
  })

  it('S02 up to 23:46: battery, Daniel delayed, the two codes used, the lock unreachable, in that order', async () => {
    const { world, sent, clock } = setup()
    const played = await world.playUntil(SAT_2346, { situation: 'S02' })
    expect({
      played: played.map((p) => [p.id, p.result]),
      events: sent.map((s) => [berlin(s.event.at), s.event.type]),
      clock: berlin(clock.now().toISOString()),
      next: world.state().upcoming.filter((r) => r.situation === 'S02')[0]?.id,
    }).toEqual({
      played: [
        ['S02-1830-battery', 'played'],
        ['S02-2210-daniel', 'played'],
        ['S02-2341-gate', 'played'],
        ['S02-2344-house-door', 'played'],
        ['S02-2346-unreachable', 'played'],
      ],
      events: [
        ['Sat 18:30', 'device.reported'],
        ['Sat 22:10', 'guest.said'],
        ['Sat 23:41', 'device.reported'],
        ['Sat 23:44', 'device.reported'],
        ['Sat 23:46', 'device.reported'],
      ],
      clock: 'Sat 23:46',
      next: 'S02-2347-daniel',
    })
  })

  it('a lock\'s report changes the simulated lock before casework hears it', async () => {
    const { world, sent } = setup()
    await world.playUntil(SAT_2346, { situation: 'S02' })
    const apartment = sent.filter((s) => s.event.type === 'device.reported' && s.event.lockId === STUDIO_11_LOCK).map((s) => s.lock)
    expect(apartment).toEqual([expect.objectContaining({ reachable: true, battery: 5 }), expect.objectContaining({ reachable: false, battery: 0 })])
  })

  it('playing until a time with nothing left still moves the clock there', async () => {
    const { world, clock } = setup()
    await world.playUntil(SAT_2346, { situation: 'S02' })
    await world.playUntil(new Date('2026-11-28T23:46:30+01:00'), { situation: 'S02' })
    expect(clock.now()).toEqual(new Date('2026-11-28T23:46:30+01:00'))
  })

  it('the clock never runs backwards: a row of the other situation that is due earlier plays at its own time', async () => {
    const { world, sent, clock } = setup()
    await world.playUntil(SAT_2346, { situation: 'S02' })
    await world.next({ situation: 'S01' })
    expect({ event: berlin(sent.at(-1)!.event.at), clock: berlin(clock.now().toISOString()) }).toEqual({ event: 'Sat 10:20', clock: 'Sat 23:46' })
  })

  it('two plays at the same moment play two rows, never one twice', async () => {
    const { world, sent } = setup()
    await Promise.all([world.next({ situation: 'S02' }), world.next({ situation: 'S02' })])
    expect(sent.map((s) => s.event.id)).toEqual(['world:S02-1830-battery', 'world:S02-2210-daniel'])
  })
})

describe('rows that only happen if', () => {
  it('Daniel asks for the key box code only if he was given the backup key, and writes he is cold only once he got in', async () => {
    const { world } = setup({ holds: { backup_key_given: true, guest_got_in: true, guest_still_stuck: false } })
    const night = await world.playUntil(new Date('2026-11-29T01:00:00+01:00'), { situation: 'S02' })
    expect(night.slice(-3).map((p) => [p.id, p.result])).toEqual([
      ['S02-2358-daniel', 'skipped'],
      ['S02-0015-daniel', 'played'],
      ['S02-0040-daniel', 'played'],
    ])
  })

  it('the technician\'s call back is skipped while no heating job is open', async () => {
    const { world, sent } = setup({ holds: { job_open: false } })
    await world.next()
    const call = await world.next()
    expect({ call: call && call.result === 'skipped' ? call.why : call, sent: sent.length }).toEqual({ call: 'only if job open', sent: 1 })
  })

  it('a partner\'s call about a guest without an open case is skipped', async () => {
    const { world } = setup({ holds: { job_open: true }, withCase: false })
    await world.next()
    expect((await world.next())?.result).toBe('skipped')
  })
})

it('rows at the same time keep the order of the script', async () => {
  const row = (id: string): WorldRow => ({ id, situation: 'S02', at: '2026-11-28T20:00:00+01:00', what: id, happen: { kind: 'device', lockId: STUDIO_11_LOCK, report: 'code_used' } })
  const { world, sent } = setup({ script: [row('b'), row('a'), { ...row('early'), at: '2026-11-28T19:00:00+01:00' }] })
  await world.playUntil(new Date('2026-11-28T21:00:00+01:00'))
  expect(sent.map((s) => s.event.id)).toEqual(['world:early', 'world:b', 'world:a'])
})

it('reset: nothing played, the locks as they were, the clock back at the snapshot', async () => {
  const { world, clock, locks } = setup()
  await world.playUntil(SAT_2346, { situation: 'S02' })
  const state = await world.reset()
  expect({
    played: state.played.length,
    upcoming: state.upcoming.length,
    clock: clock.now(),
    lock: await locks.status(STUDIO_11_LOCK),
  }).toEqual({ played: 0, upcoming: 20, clock: SNAPSHOT, lock: expect.objectContaining({ reachable: true, battery: 9 }) })
})

it('reset puts the seeded day back last, so the seed has the last word on the locks', async () => {
  const seen: (LockStatus | null)[] = []
  let locks: ReturnType<typeof setup>['locks'] | null = null
  const ready = setup({ day: { restore: async () => void seen.push(await locks!.status(STUDIO_11_LOCK)) } })
  locks = ready.locks
  await ready.world.playUntil(SAT_2346, { situation: 'S02' })
  await ready.world.reset()
  expect(seen.at(-1)).toEqual(expect.objectContaining({ reachable: true, battery: 9 }))
})

it('when the database cannot be reset, nothing is: the played events, the clock and the locks stay', async () => {
  const { world, clock, locks } = setup({ day: { restore: async () => Promise.reject(new Error('no seed to return to')) } })
  await world.playUntil(SAT_2346, { situation: 'S02' })
  const before = { played: world.state().played.length, clock: clock.now(), lock: await locks.status(STUDIO_11_LOCK) }
  await expect(world.reset()).rejects.toThrow('no seed to return to')
  expect({ played: world.state().played.length, clock: clock.now(), lock: await locks.status(STUDIO_11_LOCK) }).toEqual(before)
})

it('playing several rows in one go pauses between them, never before the first, so Realtime keeps up', async () => {
  const rowsDoneAtPause: number[] = []
  let world: ReturnType<typeof setup>['world'] | null = null
  world = setup({ pause: async () => void rowsDoneAtPause.push(world!.state().played.length) }).world
  const played = await world.playUntil(SAT_2346, { situation: 'S02' })
  expect(rowsDoneAtPause).toEqual(played.slice(1).map((_, i) => i + 1))
})
