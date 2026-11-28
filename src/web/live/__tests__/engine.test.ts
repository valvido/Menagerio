import { describe, expect, it } from 'vitest'
import { byColumn, createLive, keepJoined, mergeRow, type ChannelEvents, type LiveState, type RowChange, type RowRules, type Transport } from '../engine.ts'

type Msg = { id: string; body: string; at: string; visibility: 'guest' | 'internal' }

const msg = (id: string, at: string, body = id, visibility: Msg['visibility'] = 'guest'): Msg => ({ id, body, at, visibility })
const key = (row: Partial<Msg>) => String(row.id)
const RULES: RowRules<Msg> = { key, order: byColumn<Msg>('at', true, key), keep: (row) => row.visibility === 'guest' }
const upsert = (row: Msg): RowChange<Msg> => ({ kind: 'upsert', row })

describe('merging a change into the rows', () => {
  const rows = [msg('a', '2026-11-28T22:10:00+00:00'), msg('c', '2026-11-28T23:47:00+00:00')]

  it.each([
    ['a new row goes in its place by time', upsert(msg('b', '2026-11-28T23:00:00+00:00')), ['a', 'b', 'c']],
    ['a row that arrives twice is there once', upsert(msg('c', '2026-11-28T23:47:00+00:00')), ['a', 'c']],
    ['a row that no longer matches leaves', upsert(msg('a', '2026-11-28T22:10:00+00:00', 'a', 'internal')), ['c']],
    ['a deleted row leaves', { kind: 'delete', row: { id: 'a' } } as RowChange<Msg>, ['c']],
    ['an unknown deleted row changes nothing', { kind: 'delete', row: { id: 'x' } } as RowChange<Msg>, ['a', 'c']],
    ['a new row that does not match stays out', upsert(msg('d', '2026-11-28T23:50:00+00:00', 'd', 'internal')), ['a', 'c']],
  ])('%s', (_, change, ids) => {
    expect(mergeRow(rows, change, RULES).map((r) => r.id)).toEqual(ids)
  })

  it('an update replaces the row', () => {
    expect(mergeRow(rows, upsert(msg('a', '2026-11-28T22:10:00+00:00', 'edited')), RULES)[0]).toEqual(
      msg('a', '2026-11-28T22:10:00+00:00', 'edited'),
    )
  })

  it('orders times as instants, whatever offset or precision they came with', () => {
    const mixed = [msg('late', '2026-11-28T23:30:00.123456+00:00'), msg('early', '2026-11-29T00:20:00+01:00')]
    expect(mixed.sort(RULES.order).map((r) => r.id)).toEqual(['early', 'late'])
  })

  it('without an order, new rows go to the end', () => {
    const result = mergeRow([msg('z', '2026-11-29T00:00:00Z')], upsert(msg('a', '2026-11-28T00:00:00Z')), { key })
    expect(result.map((r) => r.id)).toEqual(['z', 'a'])
  })
})

/** A transport the test drives by hand: loads wait until the test answers them. */
function fakeTransport<V, C>() {
  const loads: { resolve(v: V): void; reject(e: Error): void }[] = []
  let handlers: { change(c: C): void; status(up: boolean): void } | null = null
  let unsubscribed = 0
  const transport: Transport<V, C> = {
    load: () => new Promise<V>((resolve, reject) => loads.push({ resolve, reject })),
    subscribe: (h) => {
      handlers = h
      return () => void unsubscribed++
    },
  }
  return {
    transport,
    loads,
    change: (c: C) => handlers!.change(c),
    status: (up: boolean) => handlers!.status(up),
    unsubscribed: () => unsubscribed,
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

function startRows() {
  const t = fakeTransport<Msg[], RowChange<Msg>>()
  const states: LiveState<Msg[]>[] = []
  const live = createLive(t.transport, (rows: Msg[], change: RowChange<Msg>) => mergeRow(rows, change, RULES))
  live.start((s) => states.push(s))
  const last = () => states[states.length - 1]
  const ids = () => last().value?.map((r) => r.id)
  return { t, live, states, last, ids }
}

const A = msg('a', '2026-11-28T22:10:00Z')
const B = msg('b', '2026-11-28T23:46:00Z')
const C = msg('c', '2026-11-28T23:47:00Z')

describe('keeping rows live', () => {
  it('shows the first load, then changes as they come', async () => {
    const { t, last, ids } = startRows()
    expect(last()).toEqual({ value: undefined, loading: true, connection: 'connecting', error: null })
    t.loads[0].resolve([A])
    await settle()
    t.change(upsert(B))
    expect({ ids: ids(), loading: last().loading }).toEqual({ ids: ['a', 'b'], loading: false })
  })

  it('a change that arrives while the load runs is not lost', async () => {
    const { t, ids } = startRows()
    t.change(upsert(C))
    t.loads[0].resolve([A])
    await settle()
    expect(ids()).toEqual(['a', 'c'])
  })

  it('loads again once the subscription is up, so changes before it are not missed', async () => {
    const { t, last, ids } = startRows()
    t.loads[0].resolve([A])
    await settle()
    t.status(true)
    expect({ loads: t.loads.length, connection: last().connection }).toEqual({ loads: 2, connection: 'live' })
    t.loads[1].resolve([A, B])
    await settle()
    expect(ids()).toEqual(['a', 'b'])
  })

  it('after the connection drops it says reconnecting, and reloads what it missed when back', async () => {
    const { t, last, ids } = startRows()
    t.status(true)
    t.loads[1].resolve([A])
    await settle()
    t.status(false)
    expect(last().connection).toBe('reconnecting')
    t.status(true)
    t.loads[2].resolve([A, B, C])
    await settle()
    expect({ ids: ids(), connection: last().connection }).toEqual({ ids: ['a', 'b', 'c'], connection: 'live' })
  })

  it('an older load that answers late does not overwrite a newer one', async () => {
    const { t, live, ids } = startRows()
    live.reload()
    t.loads[1].resolve([A, B])
    await settle()
    t.loads[0].resolve([A])
    await settle()
    expect(ids()).toEqual(['a', 'b'])
  })

  it('a failed load keeps the rows it had and says why; the next good load clears it', async () => {
    const { t, live, last, ids } = startRows()
    t.loads[0].resolve([A])
    await settle()
    live.reload()
    t.loads[1].reject(new Error('JWT expired'))
    await settle()
    expect({ ids: ids(), error: last().error, loading: last().loading }).toEqual({ ids: ['a'], error: 'JWT expired', loading: false })
    live.reload()
    t.loads[2].resolve([A, B])
    await settle()
    expect(last().error).toBeNull()
  })

  it('changes that arrive during a reload that fails are kept on top of the rows from before', async () => {
    const { t, live, last, ids } = startRows()
    t.loads[0].resolve([A])
    await settle()
    live.reload()
    t.change(upsert(B))
    t.loads[1].reject(new Error('Failed to fetch'))
    await settle()
    expect({ ids: ids(), error: last().error }).toEqual({ ids: ['a', 'b'], error: 'Failed to fetch' })
  })

  it('after stopping it unsubscribes and reports nothing more, not even a load still running', async () => {
    const { t, live, states } = startRows()
    live.stop()
    const seen = states.length
    t.loads[0].resolve([A])
    t.change(upsert(B))
    t.status(true)
    await settle()
    expect({ unsubscribed: t.unsubscribed(), newStates: states.length - seen, loads: t.loads.length }).toEqual({
      unsubscribed: 1,
      newStates: 0,
      loads: 1,
    })
  })
})

describe('keeping a query live', () => {
  it('loads the query again when a watched table changes', async () => {
    const t = fakeTransport<string[], unknown>()
    const states: LiveState<string[]>[] = []
    const live = createLive(t.transport, () => 'reload' as const)
    live.start((s) => states.push(s))
    t.loads[0].resolve(['C-2040 in progress'])
    await settle()
    t.change({ kind: 'upsert', row: { id: 1 } })
    expect(states[states.length - 1].loading).toBe(true)
    t.loads[1].resolve(['C-2040 resolved'])
    await settle()
    expect(states[states.length - 1].value).toEqual(['C-2040 resolved'])
  })

  it('a change during a load means one more load after it', async () => {
    const t = fakeTransport<string[], unknown>()
    const states: LiveState<string[]>[] = []
    createLive(t.transport, () => 'reload' as const).start((s) => states.push(s))
    t.change({ kind: 'upsert', row: { id: 1 } })
    t.loads[0].resolve(['old'])
    await settle()
    expect({ loads: t.loads.length, value: states[states.length - 1].value }).toEqual({ loads: 2, value: undefined })
    t.loads[1].resolve(['new'])
    await settle()
    expect(states[states.length - 1].value).toEqual(['new'])
  })
})

// Realtime answers a join first and subscribes to the tables after. When that
// fails it only sends a system message: the channel stays joined but silent.
describe('keeping a channel joined', () => {
  function startChannel() {
    const opened: { events: ChannelEvents; closed: boolean }[] = []
    const timers: { ms: number; run(): void; cancelled: boolean }[] = []
    const statuses: boolean[] = []
    const stop = keepJoined(
      (events) => {
        const channel = { events, closed: false }
        opened.push(channel)
        return { close: () => void (channel.closed = true) }
      },
      (up) => statuses.push(up),
      (run, ms) => {
        const timer = { ms, run, cancelled: false }
        timers.push(timer)
        return () => void (timer.cancelled = true)
      },
    )
    const current = () => opened[opened.length - 1].events
    return { opened, timers, statuses, stop, current }
  }

  it('a channel whose tables Realtime refused is not live, and joins again', () => {
    const { opened, timers, statuses, current } = startChannel()
    current().joined(true)
    current().refused()
    expect({ statuses, closed: opened[0].closed, waits: timers.map((t) => t.ms) }).toEqual({ statuses: [true, false], closed: true, waits: [1000] })
    timers[0].run()
    current().joined(true)
    expect({ channels: opened.length, statuses }).toEqual({ channels: 2, statuses: [true, false, true] })
  })

  it('waits longer after each refusal, at most 30 seconds, and starts over once live', () => {
    const { timers, current } = startChannel()
    for (let i = 0; i < 7; i++) {
      current().refused()
      timers[timers.length - 1].run()
    }
    current().joined(true)
    current().refused()
    expect(timers.map((t) => t.ms)).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000, 1000])
  })

  it('a channel that drops is reported down and left to reconnect on its own', () => {
    const { opened, timers, statuses, current } = startChannel()
    current().joined(true)
    current().joined(false)
    expect({ statuses, channels: opened.length, timers: timers.length }).toEqual({ statuses: [true, false], channels: 1, timers: 0 })
  })

  it('stopping closes the channel, cancels a pending join and ignores what still arrives', () => {
    const { opened, timers, statuses, stop } = startChannel()
    const first = opened[0].events
    first.refused()
    stop()
    first.joined(true)
    expect({ statuses, cancelled: timers[0].cancelled, closed: opened[0].closed, channels: opened.length }).toEqual({
      statuses: [false],
      cancelled: true,
      closed: true,
      channels: 1,
    })
  })

  it('a refusal from a channel already replaced changes nothing', () => {
    const { opened, timers, statuses, current } = startChannel()
    const first = current()
    first.refused()
    timers[0].run()
    first.refused()
    current().joined(true)
    expect({ statuses, channels: opened.length, timers: timers.length }).toEqual({ statuses: [false, true], channels: 2, timers: 1 })
  })
})
