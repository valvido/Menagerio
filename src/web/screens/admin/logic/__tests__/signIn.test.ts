import { describe, expect, it } from 'vitest'
import { signInTrouble } from '../signIn'
import type { EventRow } from '../timeline'

const row = (kind: string, extra: Partial<EventRow> = {}): EventRow =>
  ({ id: 1, case_id: 'C-2041', job_id: null, kind, summary: 'x', why: null, actor_kind: 'system', actor_person_id: null, rule_id: null, visibility: 'internal', guest_line: null, data: {}, occurred_at: '2026-11-28T23:40:00+01:00', ...extra }) as EventRow

describe('the Couldn’t sign in flag on a case', () => {
  it('is absent when sign-in was never a problem', () => {
    expect(signInTrouble([row('case_opened'), row('needs_you')])).toBeNull()
  })

  it('shows why sign-in failed, what they gave and how to reach them', () => {
    const flag = row('sign_in_trouble', {
      summary: 'Couldn’t sign in and could not be verified',
      why: 'No booking has this booking code.',
      data: { signIn: 'code_not_found', given: { lastName: 'Okafor', bookingCode: '5173388876', contact: '+49 151 2345678' } },
    })
    expect(signInTrouble([row('case_opened'), flag])).toEqual({
      summary: 'Couldn’t sign in and could not be verified',
      why: 'No booking has this booking code.',
      lastName: 'Okafor',
      bookingCode: '5173388876',
      contact: '+49 151 2345678',
    })
  })

  it('leaves out what they did not give, and reads only the latest flag', () => {
    const older = row('sign_in_trouble', { summary: 'first', data: { given: { lastName: 'Old' } } })
    const newer = row('sign_in_trouble', { summary: 'second', data: { given: { contact: 'a@b.de' } } })
    expect(signInTrouble([older, newer])).toEqual({ summary: 'second', why: null, lastName: null, bookingCode: null, contact: 'a@b.de' })
  })
})
