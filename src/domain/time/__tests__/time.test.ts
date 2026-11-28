import { describe, expect, it } from 'vitest'
import { atBerlin, berlinDate, whenForGuest } from '../index.ts'

const NOW = new Date('2026-11-28T10:00:00+01:00') // Saturday

describe('Berlin time', () => {
  it.each([
    ['winter', '2026-11-28', '18:00', '2026-11-28T17:00:00.000Z'],
    ['summer', '2026-07-01', '18:00', '2026-07-01T16:00:00.000Z'],
    ['just after midnight', '2026-11-29', '00:15', '2026-11-28T23:15:00.000Z'],
  ])('a wall-clock time in %s is the right moment', (_, date, time, iso) => {
    expect(atBerlin(date, time).toISOString()).toBe(iso)
  })

  it('the date is the Berlin date, not the UTC date', () => {
    expect(berlinDate(new Date('2026-11-28T23:30:00Z'))).toBe('2026-11-29')
  })

  it.each([
    ['later today', '2026-11-28T16:00:00+01:00', 'today at 16:00'],
    ['tomorrow', '2026-11-29T08:00:00+01:00', 'tomorrow at 08:00'],
    ['later', '2026-11-30T08:00:00+01:00', 'on Monday 30 November at 08:00'],
  ])('a time %s reads naturally for the guest', (_, at, expected) => {
    expect(whenForGuest(new Date(at), NOW)).toBe(expected)
  })
})
