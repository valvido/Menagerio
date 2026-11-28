// What the demo player shows after each step: the decisions live in stateAt,
// and the scenarios must only change cases and jobs they opened earlier.
import { describe, expect, it } from 'vitest'
import { DEMO_SCENARIOS } from '../scenarios'
import { stateAt, stepDuration, type DemoScenario, type DemoStep } from '../script'

const step = (over: Partial<DemoStep>): DemoStep => ({ at: '10:00', who: 'Anna', screen: 'guest', caption: 'x', do: [], ...over })
const scenario = (steps: DemoStep[]): DemoScenario => ({ id: 'T', title: 'T', summary: 'T', screens: { guest: 'g', ops: 'o', team: 't' }, steps })

const S = scenario([
  step({ at: '10:00', who: 'Anna', screen: 'guest', caption: 'Anna writes', do: [{ kind: 'say', from: 'guest', text: 'Cold' }, { kind: 'typing' }] }),
  step({
    at: '10:01',
    who: 'The agent',
    screen: 'ops',
    caption: 'The agent opens a case and a job',
    do: [
      { kind: 'openCase', case: { id: 'C-1', title: 'Cold', status: 'in_progress', urgency: 'urgent', owner: 'Agent' } },
      { kind: 'openJob', job: { id: 'J-1', title: 'Repair', team: 'PM', status: 'to_do' } },
      { kind: 'openJob', job: { id: 'J-2', title: 'Check', team: 'PM', status: 'to_do' } },
      { kind: 'log', text: 'Case opened' },
      { kind: 'suggest', text: 'Say hi' },
    ],
  }),
  step({
    at: '10:05',
    who: 'The agent',
    screen: 'team',
    caption: 'The repair is done and the agent answers',
    do: [
      { kind: 'job', id: 'J-1', patch: { status: 'done' } },
      { kind: 'case', id: 'C-1', patch: { status: 'resolved' } },
      { kind: 'say', from: 'agent', text: 'Fixed' },
      { kind: 'suggest', text: null },
    ],
  }),
])

describe('what the screens show after each step', () => {
  it('shows nothing before the first step', () => {
    expect(stateAt(S, 0)).toEqual({ played: 0, at: null, screen: null, who: null, caption: null, messages: [], typing: false, cases: [], jobs: [], log: [], suggestion: null })
  })

  it('a guest message leaves the agent typing, and its answer ends it', () => {
    expect([stateAt(S, 1).typing, stateAt(S, 3).typing]).toEqual([true, false])
  })

  it('after every step: the case, the jobs, the chat, the timeline and the step being shown', () => {
    expect(stateAt(S, 3)).toEqual({
      played: 3,
      at: '10:05',
      screen: 'team',
      who: 'The agent',
      caption: 'The repair is done and the agent answers',
      messages: [
        { from: 'guest', text: 'Cold' },
        { from: 'agent', text: 'Fixed' },
      ],
      typing: false,
      cases: [{ id: 'C-1', title: 'Cold', status: 'resolved', urgency: 'urgent', owner: 'Agent' }],
      jobs: [
        { id: 'J-1', title: 'Repair', team: 'PM', status: 'done' },
        { id: 'J-2', title: 'Check', team: 'PM', status: 'to_do' },
      ],
      log: [{ at: '10:01', text: 'Case opened' }],
      suggestion: null,
    })
  })

  it('going back a step shows the same as playing one step less', () => {
    expect(stateAt(S, 2).suggestion).toBe('Say hi')
  })

  it.each([
    ['before the start', -3, 0],
    ['past the end', 99, 3],
  ])('a step count %s stays within the scenario', (_, played, expected) => {
    expect(stateAt(S, played).played).toBe(expected)
  })

  it('opening a case that is already shown replaces it instead of showing it twice', () => {
    const again = scenario([...S.steps, step({ do: [{ kind: 'openCase', case: { id: 'C-1', title: 'Still cold', status: 'in_progress', urgency: 'high', owner: 'Agent' } }] })])
    expect(stateAt(again, 4).cases).toEqual([{ id: 'C-1', title: 'Still cold', status: 'in_progress', urgency: 'high', owner: 'Agent' }])
  })
})

it.each([
  ['a short caption still stays long enough to read', step({ caption: 'Daniel is in.' }), 3000],
  ['a long step never holds the screen too long', step({ caption: Array(200).fill('word').join(' ') }), 9000],
])('%s', (_, s, ms) => {
  expect(stepDuration(s)).toBe(ms)
})

describe.each(DEMO_SCENARIOS.map((s) => [s.id, s] as const))('scenario %s', (_, s) => {
  it('only changes cases and jobs it opened in an earlier action', () => {
    const opened = new Set<string>()
    const unknown: string[] = []
    for (const st of s.steps)
      for (const a of st.do) {
        if (a.kind === 'openCase') opened.add(a.case.id)
        if (a.kind === 'openJob') opened.add(a.job.id)
        if ((a.kind === 'case' || a.kind === 'job') && !opened.has(a.id)) unknown.push(`${st.at} ${a.kind} ${a.id}`)
      }
    expect(unknown).toEqual([])
  })

  it('never goes back in time', () => {
    const times = s.steps.map((st) => st.at)
    expect(times).toEqual([...times].sort())
  })

  it('ends with nobody typing', () => {
    expect(stateAt(s, s.steps.length).typing).toBe(false)
  })
})
