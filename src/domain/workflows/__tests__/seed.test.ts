// The workflows in supabase/seed_playbook.sql are what the Playbook screens
// and the agent's runs use: each must read back and be ready to publish.
import { describe, expect, it } from 'vitest'
import { fromVersionColumns, toVersionColumns, validate, type VersionColumns } from '../index.ts'
import { lockout } from './fixtures.ts'
import seed from '../../../../supabase/seed_playbook.sql?raw'

const seeded = [...seed.matchAll(/\$workflow\$([\s\S]*?)\$workflow\$/g)].map((m) => JSON.parse(m[1]) as VersionColumns)
const topicOf = (w: VersionColumns) => (w.trigger as { topic: string }).topic

describe('the seeded workflows', () => {
  it('cover each process of HOW_WE_WORK and the situations it leaves out (a later version of one shares its topic)', () => {
    expect([...new Set(seeded.map(topicOf))]).toEqual([
      'access',
      'heating, hot water',
      'check-out time',
      'check-in time',
      'extension',
      'parking',
      'items',
      'repair',
      'wifi, internet',
      'cleanliness',
      'move',
      'building',
      'noise',
      'pests',
      'pets',
      'compensation',
    ])
  })

  it.each(seeded.map((w) => [topicOf(w), w] as const))('the %s workflow reads back and may be published', (_, columns) => {
    const read = fromVersionColumns(columns)
    expect(read.ok && validate(read.value)).toEqual([])
  })

  it('all start on a guest\'s message, the only event the agent picks a workflow on', () => {
    expect(seeded.filter((w) => (w.trigger as { event: string }).event !== 'guest.said').map(topicOf)).toEqual([])
  })
})

describe('version columns', () => {
  it('a workflow reads back as it was stored', () => {
    expect(fromVersionColumns(toVersionColumns(lockout()))).toEqual({ ok: true, value: lockout() })
  })

  it('limits missing from the row get their defaults', () => {
    const read = fromVersionColumns({ ...toVersionColumns(lockout()), limits: { unlocksPerStay: 1 } })
    expect(read.ok && read.value.limits).toEqual({ unlocksPerStay: 1, maxCompensationEur: 0, handToPersonAfterMinutes: 30 })
  })

  it.each([
    ['a graph without steps', { graph: { start: null } }],
    ['two steps with one id', { graph: { start: 'a', steps: [1, 2].map(() => ({ id: 'a', type: 'resolve_case', title: 'x', fields: {}, next: {} })) } }],
    ['an unknown step type', { graph: { start: 'a', steps: [{ id: 'a', type: 'dance', title: 'x', fields: {}, next: {} }] } }],
    ['an unknown agent level', { level: 'reckless' }],
    ['a trigger without a condition', { trigger: { event: 'guest.said', topic: '' } }],
  ])('refuses %s', (_, change) => {
    expect(fromVersionColumns({ ...toVersionColumns(lockout()), ...change } as VersionColumns)).toEqual({ ok: false, issues: expect.any(Array) })
  })
})
