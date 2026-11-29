import { describe, expect, it } from 'vitest'
import type { Json } from '../../../../../domain/db.types'
import type { Stay } from '../../data'
import { agentSteps, currentStep } from '../agentLive'
import { aJob, aMessage, anEvent, PM_BERLIN } from './rows'

// The agent's live view of Daniel's case in S02, the version where the unlock works.

const CASE = 'C-2050'
const at = (time: string, day = '28') => `2026-11-${day}T${time}+01:00`
const DANIEL: Stay = {
  id: 'rsv-198d6c3f0eda',
  guestName: 'Daniel Okafor',
  bookingCode: '5173388875',
  channel: 'Booking.com',
  arrival: '2026-11-28',
  departure: '2026-12-01',
  unitId: 'unt-04d1cfc2733a',
  unitName: 'Lindenhof Studio 11',
}
const stuck = aMessage({ id: '1', case_id: CASE, created_at: at('23:47:00'), body: 'The door of the apartment does not open.' })
const event = (id: number, time: string, kind: string, summary: string, data: { [key: string]: Json } = {}) =>
  anEvent({ id, case_id: CASE, occurred_at: at(time), kind, summary, data })
const EVENING = [
  event(1, '23:47:01', 'case_opened', 'Opened: Cannot get in'),
  event(2, '23:47:02', 'lock_checked', 'Courtyard gate ✓ 23:41 · House door ✓ 23:44 · Apartment door: online, no code used yet, battery 5%', { doors: [{ reachable: true }] }),
  event(3, '23:47:03', 'rule_checked', 'Remote unlock allowed: active booking, check-in window, 1st unlock this stay', { allowed: true }),
  event(4, '23:47:04', 'door_unlock', 'Opened the apartment door remotely', { door: 'apartment_door', result: 'opened', confirmedAt: at('23:48:06') }),
  event(5, '23:47:05', 'agent_waiting', 'Waiting for the guest to confirm “I’m in” · escalate to the night phone (Marek Nowak) after 3 min'),
]
const battery = aJob({ id: 'J-5130', title: 'Change lock batteries (5%) · Lindenhof Studio 11', due_at: at('23:30:00') })
const steps = (over: { messages?: ReturnType<typeof aMessage>[]; events?: ReturnType<typeof anEvent>[]; jobs?: ReturnType<typeof aJob>[] } = {}) =>
  agentSteps({
    caseId: CASE,
    messages: over.messages ?? [stuck],
    events: over.events ?? EVENING,
    stay: DANIEL,
    jobs: over.jobs ?? [battery],
    teamName: (id) => (id === PM_BERLIN ? 'Property Management Berlin' : id),
  })

describe('the agent live view', () => {
  it('shows each step in order, ending with the opening confirmed by the lock, the wait, and the batteries job', () => {
    expect(steps().map((s) => [s.label, s.tone])).toEqual([
      ['Guest message', 'done'],
      ['Identified', 'done'],
      ['Case opened', 'done'],
      ['Lock data', 'done'],
      ['Rule check', 'ok'],
      ['Unlocked', 'ok'],
      ['Waiting', 'now'],
      ['Follow-up', 'next'],
    ])
  })

  it('says who the agent identified and that check-in is today', () => {
    expect(steps().find((s) => s.label === 'Identified')?.text).toBe('Daniel Okafor · rsv-198d6c3f0eda · Booking.com · check-in today')
  })

  it('takes the confirmation time from the lock, to the second', () => {
    expect(steps().find((s) => s.label === 'Unlocked')?.text).toBe('Unlocked · confirmed by lock 23:48:06')
  })

  it('a failed opening and a refused rule check show as failures', () => {
    const failed = steps({
      events: [
        event(2, '23:47:02', 'lock_checked', 'Apartment door: not reachable 23:46, battery 0%', { doors: [{ reachable: false }] }),
        event(3, '23:47:03', 'rule_checked', 'Backup key not allowed: no key box code on file', { allowed: false }),
        event(4, '23:47:04', 'door_unlock', 'Could not open the apartment door remotely: the lock does not answer', { door: 'apartment_door', result: 'unreachable' }),
      ],
    })
    expect(failed.filter((s) => s.at).map((s) => [s.label, s.tone])).toEqual([
      ['Guest message', 'done'],
      ['Identified', 'done'],
      ['Lock data', 'bad'],
      ['Rule check', 'bad'],
      ['Unlock failed', 'bad'],
    ])
  })

  it.each([
    ['the guest wrote again', { messages: [stuck, aMessage({ id: '2', case_id: CASE, created_at: at('23:48:30'), body: 'Yes, I’m in' })] }],
    ['the guest confirmed', { events: [...EVENING, event(6, '23:48:31', 'guest_confirmed', 'The guest confirmed the fix')] }],
    ['the night phone took over', { events: [...EVENING, event(6, '23:50:05', 'wait_escalated', 'No “I’m in” from the guest in time')] }],
  ])('the wait is over once %s', (_, over) => {
    expect(steps(over).find((s) => s.label === 'Waiting')?.tone).toBe('done')
  })

  it('leaves out the guest messages of other cases and finished jobs', () => {
    const other = aMessage({ id: '9', case_id: 'C-1999', created_at: at('22:10:00'), body: 'Flight delayed' })
    const result = steps({ messages: [other, stuck], jobs: [battery, aJob({ id: 'J-1', status: 'done' }), aJob({ id: 'J-2', status: 'cancelled' })] })
    expect({
      messages: result.filter((s) => s.label === 'Guest message').map((s) => s.key),
      jobs: result.filter((s) => s.label === 'Follow-up').map((s) => s.key),
    }).toEqual({ messages: ['m-1'], jobs: ['j-J-5130'] })
  })

  it('the current step is what the agent waits for, else the latest step', () => {
    expect(currentStep(steps())?.label).toBe('Waiting')
    expect(currentStep(steps({ events: EVENING.slice(0, 4) }))?.label).toBe('Unlocked')
  })

  it('turns knowledge_used into a Playbook Brain step with clickable citations', () => {
    const cited = event(10, '23:47:01', 'knowledge_used', 'Checked Playbook Brain (Heating): WG: Wartungsarbeiten Heizung Vorderhaus', {
      topic: 'Heating',
      sources: [{ id: 'email:e-42', title: 'WG: Wartungsarbeiten Heizung Vorderhaus', kind: 'Notice' }],
    })
    const step = steps({ events: [cited] }).find((s) => s.label === 'Playbook Brain')
    expect(step).toMatchObject({
      label: 'Playbook Brain',
      tone: 'done',
      citations: [{ id: 'email:e-42', title: 'WG: Wartungsarbeiten Heizung Vorderhaus', kind: 'Notice' }],
    })
  })
})
