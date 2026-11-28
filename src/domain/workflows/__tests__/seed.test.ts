// The workflows in supabase/seed_app.sql are what the Playbook screens and the
// first runs use: each must read back and be ready to publish.
import { describe, expect, it } from 'vitest'
import { fromVersionColumns, toVersionColumns, validate, type VersionColumns } from '../index.ts'
import { lockout } from './fixtures.ts'
import seed from '../../../../supabase/seed_app.sql?raw'

const seeded = [...seed.matchAll(/\$workflow\$([\s\S]*?)\$workflow\$/g)].map((m) => JSON.parse(m[1]) as VersionColumns)

describe('the seeded workflows', () => {
  it('are the lockout and the heating workflow', () => {
    expect(seeded.map((w) => (w.trigger as { topic: string }).topic)).toEqual(['access', 'heating, hot water'])
  })

  it.each(seeded.map((w, i) => [i, w] as const))('workflow %i reads back and may be published', (_, columns) => {
    const read = fromVersionColumns(columns)
    expect(read.ok && validate(read.value)).toEqual([])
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
