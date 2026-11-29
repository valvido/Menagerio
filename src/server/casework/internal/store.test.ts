import { describe, expect, it } from 'vitest'
import { createStamps } from './store.ts'

// The row clock of one casework instance (createStamps). How two instances keep one
// conversation in order is tested against the database in __tests__/row-times.test.ts.

const FROZEN = '2026-11-28T10:00:00+01:00'
const from = Date.parse(FROZEN)

describe('the row clock of one instance', () => {
  it('counts a millisecond per row from the event’s time, across events', () => {
    const stamps = createStamps()
    const stamp = stamps(FROZEN)
    expect([stamp(), stamp(), stamps(FROZEN)()].map((d) => d.getTime() - from)).toEqual([0, 1, 2])
  })

  it('writes after a newer row another instance wrote, for this event only', () => {
    const stamps = createStamps()
    const stamp = stamps(FROZEN)
    stamp.after?.(new Date(from + 39))
    const another = stamps(FROZEN)
    const older = stamps(FROZEN)
    older.after?.(new Date(from - 5000))
    older.after?.(null)
    expect({
      afterTheNewestRow: [stamp(), stamp()].map((d) => d.getTime() - from),
      // Another conversation handled by this instance is not moved by it.
      anotherEvent: another().getTime() - from,
      // An older row, or none, changes nothing.
      olderRow: older().getTime() - from,
    }).toEqual({ afterTheNewestRow: [40, 41], anotherEvent: 2, olderRow: 3 })
  })

  it('never goes back to the event’s time once it wrote later', () => {
    const stamps = createStamps()
    const stamp = stamps(FROZEN)
    stamp.after?.(new Date(from + 10))
    const first = stamp().getTime()
    stamp.after?.(new Date(from + 5))
    expect(stamp().getTime()).toBe(first + 1)
  })
})
