import { describe, expect, it } from 'vitest'
import { diff, summary } from '../index.ts'
import { edited, lockout } from './fixtures.ts'

describe('summary', () => {
  it('tells the workflow in the order a run meets the steps, with where each outcome leads', () => {
    expect(summary(lockout())).toMatchInlineSnapshot(`
      "When: Guest says · access: The guest cannot get into the apartment.
      Agent level Balanced, up to 30 s per decision. Limits: at most 2 remote unlocks per stay, no compensation, a person after 30 min.
      1. Unlock the door: Open the apartment door remotely. Worked: go to 2. Failed: go to 3.
      2. Resolve the case: Resolve the case. The case is resolved.
      3. Give the key box code: Give the guest the key box code, open a job until the key is back. Worked: go to 2. Failed: go to 4.
      4. Urgent job for Property Management: Open an urgent repair job for Property Management: Guest cannot get in. Worked: go to 5.
      5. Hand to a person: Hand to a person in Guest Communication with a handover note. The case goes to Needs you."
    `)
  })

  it('says which steps no run reaches, which outcomes are open, and which steps ask a person', () => {
    const draft = edited(lockout(), [
      { op: 'connect', from: 'key_box', outcome: 'failed', to: null },
      { op: 'setStep', stepId: 'unlock', acts: 'asks_at_night' },
      { op: 'addStep', type: 'branch', id: 'night', title: 'Is it night?', fields: { condition: 'It is after 23:00' } },
    ])
    const lines = summary(draft).split('\n')
    expect([lines[2], lines[4], lines.slice(5)]).toEqual([
      '1. Unlock the door: Open the apartment door remotely (runs, asks at night). Worked: go to 2. Failed: go to 3.',
      '3. Give the key box code: Give the guest the key box code, open a job until the key is back. Worked: go to 2. Failed: not decided yet.',
      [
        '4. Urgent job for Property Management: Open an urgent repair job for Property Management: Guest cannot get in (not reached). Worked: go to 5.',
        '5. Hand to a person: Hand to a person in Guest Communication with a handover note (not reached). The case goes to Needs you.',
        '6. Is it night?: Check: It is after 23:00 (not reached). Yes: not decided yet. No: not decided yet.',
      ],
    ])
  })
})

describe('diff', () => {
  it('nothing changed, no changes', () => {
    expect(diff(lockout(), lockout())).toEqual([])
  })

  it('lists the changes the builder made, step by step, in plain words', () => {
    const after = edited(lockout(), [
      { op: 'setStep', stepId: 'unlock', acts: 'asks_at_night' },
      { op: 'setField', stepId: 'urgent_job', field: 'urgency', value: 'high' },
      {
        op: 'addStep',
        type: 'notify_on_call',
        id: 'night_phone',
        fields: { who: 'night_phone', message: 'Guest locked out' },
        after: { stepId: 'urgent_job', outcome: 'worked' },
      },
      { op: 'setLimits', limits: { unlocksPerStay: 1 } },
    ])
    expect(diff(lockout(), after)).toEqual([
      { stepId: null, change: 'changed', what: 'Limit', before: 'at most 2 remote unlocks per stay', after: 'at most 1 remote unlock per stay' },
      { stepId: 'unlock', change: 'changed', what: 'Who acts', before: 'Runs', after: 'Runs, asks at night' },
      { stepId: 'urgent_job', change: 'changed', what: 'Urgency', before: 'urgent', after: 'high' },
      { stepId: 'urgent_job', change: 'changed', what: 'Worked leads to', before: 'Hand to a person', after: 'Notify whoever is on call' },
      { stepId: 'night_phone', change: 'added', what: 'Step', before: null, after: 'Notify whoever is on call: Text the night phone: “Guest locked out”' },
    ])
  })

  it('a removed step and the edges into it', () => {
    const after = edited(lockout(), { op: 'removeStep', stepId: 'key_box' })
    expect(diff(lockout(), after)).toEqual([
      { stepId: 'key_box', change: 'removed', what: 'Step', before: 'Give the key box code', after: null },
      { stepId: 'unlock', change: 'changed', what: 'Failed leads to', before: 'Give the key box code', after: null },
    ])
  })
})
