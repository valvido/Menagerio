import { describe, expect, it } from 'vitest'
import { actionLog, agentFor, ALL_ON, gateCall, lastUndoable, offeredTools, whyOff, type ActionEvent, type Controls, type HeldAction } from '../index.ts'

// Agent control's rules: when the agent may decide, which tools it is offered,
// what happens to each call, the action log and what Undo may reverse.

const controls = (over: { switches?: Partial<Controls['switches']>; tools?: Controls['tools']; case?: Controls['case'] } = {}): Controls => ({
  switches: { ...ALL_ON.switches, ...over.switches },
  tools: over.tools ?? {},
  case: over.case ?? null,
})

describe('which agent acts on a wake', () => {
  it.each([
    ['a guest writing in the chat', { trigger: 'guest_message', channel: 'chat' as const }, 'guest_chat'],
    ['a guest talking by voice', { trigger: 'guest_message', channel: 'voice' as const }, 'voice'],
    ["a colleague's instruction", { trigger: 'colleague_instruction' }, 'guest_chat'],
    ['a job update', { trigger: 'job_update' }, 'tickets'],
    ['a lock report', { trigger: 'device' }, 'tickets'],
    ["a partner's report", { trigger: 'partner_report' }, 'tickets'],
    ['a job timer', { trigger: 'job_timer' }, 'tickets'],
    ['a workflow timer', { trigger: 'workflow_timer' }, 'workflows'],
    ['a guest message a workflow run waits for', { trigger: 'guest_message', channel: 'chat' as const, run: true }, 'workflows'],
  ])('%s', (_, waking, agent) => {
    expect(agentFor(waking)).toBe(agent)
  })
})

describe('when the agent may decide', () => {
  const chat = { trigger: 'guest_message', channel: 'chat' as const }
  it.each([
    ['everything on', controls(), chat, null],
    ['paused on the case, also with every switch on', controls({ case: { paused: true, level: null } }), chat, 'The agent is paused on this case'],
    ['all agents off', controls({ switches: { all: false } }), chat, 'All agents are paused'],
    ['the guest agent off, for a chat message', controls({ switches: { guest_chat: false } }), chat, 'Guest agent is off'],
    ['the voice agent off does not stop the chat', controls({ switches: { voice: false } }), chat, null],
    ['the voice agent off, for a voice message', controls({ switches: { voice: false } }), { trigger: 'guest_message', channel: 'voice' as const }, 'Voice agent is off'],
    ['the ticket agent off, for a job update', controls({ switches: { tickets: false } }), { trigger: 'job_update' }, 'Ticket agent is off'],
    ['the workflow runner off, for a run', controls({ switches: { workflows: false } }), { ...chat, run: true }, 'Workflow runner is off'],
  ])('%s', (_, c, waking, expected) => {
    expect(whyOff(c, waking)).toBe(expected)
  })
})

describe('what happens to a call', () => {
  it.each([
    ['a tool without a setting runs', controls(), 'openJob', 0, { do: 'run' }],
    ['a tool switched off is refused', controls({ tools: { unlockDoor: { mode: 'off', maxPerStay: null } } }), 'unlockDoor', 0, { do: 'refuse', why: 'unlockDoor is switched off' }],
    ['job tools are off with the ticket agent', controls({ switches: { tickets: false } }), 'updateJob', 0, { do: 'refuse', why: 'updateJob is off with the Ticket agent' }],
    ['followWorkflow is off with the workflow runner', controls({ switches: { workflows: false } }), 'followWorkflow', 0, { do: 'refuse', why: 'followWorkflow is off with the Workflow runner' }],
    ['under its limit it runs', controls({ tools: { unlockDoor: { mode: 'on', maxPerStay: 2 } } }), 'unlockDoor', 1, { do: 'run' }],
    ['at its limit it is refused', controls({ tools: { unlockDoor: { mode: 'on', maxPerStay: 2 } } }), 'unlockDoor', 2, { do: 'refuse', why: 'unlockDoor reached its limit of 2 per stay' }],
    ['a limit of 0 refuses the first call', controls({ tools: { openJob: { mode: 'on', maxPerStay: 0 } } }), 'openJob', 0, { do: 'refuse', why: 'openJob reached its limit of 0 per stay' }],
    ['a guest is never left without an answer: reply stays on whatever is stored', controls({ tools: { reply: { mode: 'off', maxPerStay: 0 } } }), 'reply', 5, { do: 'run' }],
    ['reply may still ask a person first', controls({ tools: { reply: { mode: 'ask', maxPerStay: 0 } } }), 'reply', 5, { do: 'hold', why: 'reply asks a person first' }],
    ['handing to a person always runs, never off, limited or waiting', controls({ tools: { handToPerson: { mode: 'ask', maxPerStay: 0 } } }), 'handToPerson', 3, { do: 'run' }],
    ['handToPerson switched off still runs', controls({ tools: { handToPerson: { mode: 'off', maxPerStay: null } } }), 'handToPerson', 0, { do: 'run' }],
    ['over its limit it is refused, also when it asks first', controls({ tools: { lateCheckOut: { mode: 'ask', maxPerStay: 1 } } }), 'lateCheckOut', 1, { do: 'refuse', why: 'lateCheckOut reached its limit of 1 per stay' }],
    ['a tool set to ask first is held', controls({ tools: { lateCheckOut: { mode: 'ask', maxPerStay: null } } }), 'lateCheckOut', 0, { do: 'hold', why: 'lateCheckOut asks a person first' }],
    ['Careful holds every message', controls({ case: { paused: false, level: 'careful' } }), 'reply', 0, { do: 'hold', why: 'Careful on this case: every message waits for a person' }],
    ['Careful lets other tools run', controls({ case: { paused: false, level: 'careful' } }), 'openJob', 0, { do: 'run' }],
  ])('%s', (_, c, tool, used, expected) => {
    expect(gateCall(c, tool, used)).toEqual(expected)
  })

  it('a tool switched off is not offered, one over its limit still is', () => {
    const tools = ['reply', 'openJob', 'unlockDoor', 'followWorkflow'].map((name) => ({ name }))
    const c = controls({ switches: { workflows: false }, tools: { unlockDoor: { mode: 'off', maxPerStay: null }, openJob: { mode: 'on', maxPerStay: 0 }, reply: { mode: 'off', maxPerStay: null } } })
    expect(offeredTools(tools, c).map((t) => t.name)).toEqual(['reply', 'openJob'])
  })
})

const ev = (id: number, kind: string, at: string, data: Record<string, unknown> = {}, summary = kind): ActionEvent => ({
  id,
  case_id: 'C-1',
  kind,
  summary,
  data,
  occurred_at: `2026-11-28T18:${at}:00+01:00`,
})
const held = (id: string, status: HeldAction['status'], at: string): HeldAction => ({
  id,
  case_id: 'C-1',
  tool: 'reply',
  why: 'reply asks a person first',
  status,
  created_at: `2026-11-28T18:${at}:00+01:00`,
  args: { text: 'Hi' },
})

describe('the action log', () => {
  it('shows each action with its state, newest first, and an approved held call as the call it ran', () => {
    const events = [
      ev(1, 'agent_called', '01', { call: 'openJob', undo: { jobId: 'J-1' } }),
      ev(2, 'agent_tool_refused', '02', { call: 'unlockDoor' }),
      ev(3, 'agent_suggested', '03', { call: 'updateJob' }),
      ev(4, 'agent_held_back', '04'),
      ev(5, 'agent_action_undone', '05', { eventId: '1' }),
      ev(6, 'agent_called', '06', { call: 'reply', heldId: 'h1' }),
      ev(7, 'case_opened', '07'),
    ]
    const rows = actionLog(events, [held('h1', 'approved', '00'), held('h2', 'held', '08'), held('h3', 'dismissed', '09')])
    expect(rows.map((r) => [r.tool, r.status])).toEqual([
      ['reply', 'stopped'],
      ['reply', 'waiting'],
      ['reply', 'done'],
      [null, 'stopped'],
      ['updateJob', 'suggested'],
      ['unlockDoor', 'refused'],
      ['openJob', 'undone'],
    ])
  })
})

describe('what Undo may reverse', () => {
  it('the newest job the agent opened that is still open', () => {
    const events = [ev(1, 'agent_called', '01', { call: 'openJob', undo: { jobId: 'J-1' } }, 'openJob: Heating'), ev(2, 'agent_called', '02', { call: 'openJob', undo: { jobId: 'J-2' } }, 'openJob: Window')]
    expect(lastUndoable(events, new Set(['J-1', 'J-2']))).toEqual({ eventId: '2', jobId: 'J-2', summary: 'openJob: Window' })
  })

  it('a message is never undoable, so a reply after the job leaves the job to undo', () => {
    const events = [ev(1, 'agent_called', '01', { call: 'openJob', undo: { jobId: 'J-1' } }, 'openJob: Heating'), ev(2, 'agent_called', '02', { call: 'reply' })]
    expect(lastUndoable(events, new Set(['J-1']))?.jobId).toBe('J-1')
  })

  it('a job already undone, or no longer open, cannot be undone', () => {
    const events = [
      ev(1, 'agent_called', '01', { call: 'openJob', undo: { jobId: 'J-1' } }),
      ev(2, 'agent_called', '02', { call: 'openJob', undo: { jobId: 'J-2' } }),
      ev(3, 'agent_action_undone', '03', { eventId: '2' }),
    ]
    expect(lastUndoable(events, new Set(['J-2']))).toBeNull()
    expect(lastUndoable(events, new Set(['J-1', 'J-2']))?.jobId).toBe('J-1')
  })

  it('only replies: nothing to undo', () => {
    expect(lastUndoable([ev(1, 'agent_called', '01', { call: 'reply' })], new Set())).toBeNull()
  })
})
