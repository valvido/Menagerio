import { describe, expect, it } from 'vitest'
import { serverTime } from '../clock.ts'

// The screens count due times and overdue jobs from the server's clock, not
// the browser's: in a demo the server stands at Saturday 10:00 (or wherever
// the world player moved it) while the browser's clock says something else.

const BROWSER_AT_SAMPLE = Date.parse('2026-11-28T16:44:00+01:00')
const MINUTE = 60_000

describe("the screens' time follows the server's clock", () => {
  it("a fixed server clock stands at the server's time, however long the page is open", () => {
    const sample = { now: '2026-11-28T11:40:00+01:00', moving: false, at: BROWSER_AT_SAMPLE }
    expect(serverTime(sample, BROWSER_AT_SAMPLE + 5 * MINUTE).toISOString()).toBe(new Date('2026-11-28T11:40:00+01:00').toISOString())
  })

  it("a moving server clock moves on by the time passed since it was read", () => {
    const sample = { now: '2026-11-28T11:40:00+01:00', moving: true, at: BROWSER_AT_SAMPLE }
    expect(serverTime(sample, BROWSER_AT_SAMPLE + 5 * MINUTE).toISOString()).toBe(new Date('2026-11-28T11:45:00+01:00').toISOString())
  })

  it("before the server answered, the browser's time is used", () => {
    expect(serverTime(null, BROWSER_AT_SAMPLE).getTime()).toBe(BROWSER_AT_SAMPLE)
  })
})
