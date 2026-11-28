import { describe, expect, it } from 'vitest'
import { ago, dueLabel } from '../time'
import { NOW } from './rows'

const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000)

describe('due and ago in words', () => {
  it.each([
    ['due in 40 min', at(40)],
    ['due in 2 h 15 min', at(135)],
    ['due now', at(0.5)],
    ['12 min overdue', at(-12)],
    ['3 days overdue', at(-3 * 24 * 60)],
  ])('%s', (label, due) => {
    expect(dueLabel(due, NOW)).toBe(label)
  })

  it.each([
    ['just now', at(-0.5)],
    ['5 min ago', at(-5)],
    ['2 h ago', at(-120)],
  ])('%s', (label, then) => {
    expect(ago(then, NOW)).toBe(label)
  })
})
