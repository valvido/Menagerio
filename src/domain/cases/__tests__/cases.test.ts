import { describe, expect, it } from 'vitest'
import { caseStatus } from '../index.ts'

describe('where a case stands', () => {
  it.each([
    ['open jobs keep it in progress', 'in_progress', ['done', 'in_progress'], true, 'in_progress'],
    ['every job done but the guest has not confirmed: waiting on the guest', 'in_progress', ['done', 'done'], false, 'waiting_on_guest'],
    ['every job done and the guest confirmed: resolved', 'waiting_on_guest', ['done', 'done'], true, 'resolved'],
    ['no jobs and the guest confirmed: resolved', 'in_progress', [], true, 'resolved'],
    ['no jobs and no confirmation: in progress', 'in_progress', [], false, 'in_progress'],
    ['the guest writing again while jobs are open: back in progress', 'waiting_on_guest', ['to_do'], false, 'in_progress'],
    ['Needs you stays until a colleague takes over', 'needs_you', ['done'], true, 'needs_you'],
    ['resolved stays resolved', 'resolved', ['to_do'], false, 'resolved'],
  ] as const)('%s', (_, current, jobs, guestConfirmed, expected) => {
    expect(caseStatus({ current, jobs: [...jobs], guestConfirmed })).toBe(expected)
  })
})
