import { describe, expect, it } from 'vitest'
import { ALL_ON } from '../../../../../domain/agents'
import { agentCounts, filterLive, liveCases, sessionItems, switchesOf, undoableOn, type ActionEventRow, type HeldRow } from '../agents'
import { aCase, aMessage, AYLIN } from './rows'

// Which cases Agent control shows as live and in what state, and what the
// screens may offer: Undo only when something can be undone.

const held = (caseId: string, status: HeldRow['status'] = 'held'): HeldRow => ({
  id: `h-${caseId}-${status}`,
  case_id: caseId,
  tool: 'reply',
  args: { text: 'Hi' },
  why: 'reply asks a person first',
  wake: {},
  status,
  created_at: '2026-11-28T17:30:00+01:00',
  decided_at: status === 'held' ? null : '2026-11-28T17:40:00+01:00',
  decided_by_id: status === 'held' ? null : AYLIN,
})

const action = (id: number, caseId: string, at: string, data: Record<string, unknown>, kind = 'agent_called', summary = `${data.call}`): ActionEventRow => ({
  id,
  case_id: caseId,
  kind,
  summary,
  data: data as never,
  occurred_at: `2026-11-28T17:${at}:00+01:00`,
})

describe('the live cases', () => {
  const cases = [
    aCase({ id: 'C-1', created_at: '2026-11-28T17:01:00+01:00' }),
    aCase({ id: 'C-2', created_at: '2026-11-28T17:02:00+01:00', agent_paused_at: '2026-11-28T17:20:00+01:00', agent_paused_by_id: AYLIN }),
    aCase({ id: 'C-3', created_at: '2026-11-28T17:03:00+01:00', status: 'needs_you', needs_you_reason: 'guest_asked', handover_note: 'n' }),
    aCase({ id: 'C-4', created_at: '2026-11-28T17:04:00+01:00', status: 'waiting_on_guest' }),
    aCase({ id: 'C-5', created_at: '2026-11-28T17:05:00+01:00' }),
    aCase({ id: 'C-6', status: 'resolved', resolved_at: '2026-11-28T17:30:00+01:00' }),
    aCase({ id: 'C-7', taken_over_by_id: AYLIN, taken_over_at: '2026-11-28T17:30:00+01:00' }),
  ]
  const helds = [held('C-5'), held('C-1', 'approved')]

  it('are the open cases nobody took over: held for approval first, then paused, Needs you, waiting, working, newest first', () => {
    const live = liveCases(cases, helds, [], [], ALL_ON.switches)
    expect(live.map((l) => [l.c.id, l.status])).toEqual([
      ['C-5', 'approval'],
      ['C-2', 'paused'],
      ['C-3', 'needs_you'],
      ['C-4', 'waiting'],
      ['C-1', 'working'],
    ])
  })

  it('a case whose guest spoke last is on voice, and is off while the voice agent is', () => {
    const voice = [aMessage({ id: 'm1', created_at: '2026-11-28T17:10:00+01:00', channel: 'voice' })]
    const live = liveCases([cases[0]], [], voice, [], { ...ALL_ON.switches, voice: false })
    expect(live.map((l) => [l.channel, l.status])).toEqual([['voice', 'off']])
  })

  it('all agents off: every case without a held action is off', () => {
    const live = liveCases(cases, helds, [], [], { ...ALL_ON.switches, all: false })
    expect(live.map((l) => l.status)).toEqual(['approval', 'paused', 'off', 'off', 'off'])
  })

  it('Doing now is the newest call the agent ran on the case', () => {
    const actions = [action(1, 'C-1', '10', { call: 'openJob' }), action(2, 'C-1', '20', { call: 'reply' }), action(3, 'C-1', '30', { call: 'unlockDoor' }, 'agent_tool_refused')]
    expect(liveCases([cases[0]], [], [], actions, ALL_ON.switches)[0].doing).toBe('reply')
  })

  it('filters and counts', () => {
    const live = liveCases(cases, helds, [], [], ALL_ON.switches)
    expect({
      approval: filterLive(live, 'approval').map((l) => l.c.id),
      paused: filterLive(live, 'paused').map((l) => l.c.id),
      counts: agentCounts(live),
    }).toEqual({ approval: ['C-5'], paused: ['C-2'], counts: { live: 5, chat: 5, voice: 0, paused: 1, needsYou: 1 } })
  })

  it('a switch without a row is on', () => {
    expect(switchesOf([{ agent: 'voice', is_on: false }])).toEqual({ ...ALL_ON.switches, voice: false })
  })
})

describe('Undo on a case', () => {
  it('is offered for a job the agent opened while it is open, never for a message', () => {
    const actions = [action(1, 'C-1', '10', { call: 'openJob', undo: { jobId: 'J-1' } }, 'agent_called', 'openJob: Heating'), action(2, 'C-1', '11', { call: 'reply' })]
    expect(undoableOn('C-1', actions, [{ id: 'J-1', status: 'to_do' }])).toEqual({ eventId: '1', jobId: 'J-1', summary: 'openJob: Heating' })
    expect(undoableOn('C-1', actions, [{ id: 'J-1', status: 'cancelled' }])).toBeNull()
    expect(undoableOn('C-1', [actions[1]], [])).toBeNull()
  })
})

describe('the watched case', () => {
  it('shows the chat and every call in order, without drafts or internal notes, and marks an undone call', () => {
    const messages = [
      aMessage({ id: 'm1', case_id: 'C-1', created_at: '2026-11-28T17:10:00+01:00', body: 'No heating' }),
      aMessage({ id: 'm2', case_id: 'C-1', created_at: '2026-11-28T17:11:00+01:00', author_kind: 'agent', body: 'On it' }),
      aMessage({ id: 'm3', case_id: 'C-1', created_at: '2026-11-28T17:12:00+01:00', author_kind: 'agent', visibility: 'internal', draft_status: 'open', body: 'draft' }),
      aMessage({ id: 'm4', case_id: 'C-9', created_at: '2026-11-28T17:12:00+01:00', body: 'other case' }),
    ]
    const event = (id: number, kind: string, at: string, data: Record<string, unknown> = {}) => ({
      ...action(id, 'C-1', at, data, kind, kind),
      job_id: null,
      why: null,
      actor_kind: 'agent' as const,
      actor_person_id: null,
      rule_id: null,
      visibility: 'internal' as const,
      guest_line: null,
    })
    const events = [
      event(1, 'agent_called', '11', { call: 'openJob' }),
      event(2, 'agent_held', '12', { call: 'reply' }),
      event(3, 'agent_action_undone', '13', { eventId: '1' }),
    ]
    expect(sessionItems('C-1', messages, events).map((i) => (i.type === 'call' ? `${i.tool}:${i.status}` : i.type === 'message' ? i.body : i.summary))).toEqual([
      'No heating',
      'On it',
      'openJob:undone',
      'agent_action_undone',
    ])
  })
})
