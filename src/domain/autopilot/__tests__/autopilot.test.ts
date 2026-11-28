import { describe, expect, it } from 'vitest'
import { autopilotLine, demoWindows, parseDemoRun, readAutopilotLine } from '../index.ts'

const SCREEN = { width: 1440, height: 900 }

describe('which runs the autopilot accepts', () => {
  it.each([
    ['everyone in S01 watches in the scenario’s order', { scenario: 'S01', watch: 'everyone', screen: SCREEN }, { scenario: 'S01', watch: ['marek', 'anna', 'jonas', 'camille', 'sophie'], screen: SCREEN }],
    ['one person', { scenario: 'S02', watch: ['daniel'], screen: SCREEN }, { scenario: 'S02', watch: ['daniel'], screen: SCREEN }],
    ['several people come in the scenario’s order, each once', { scenario: 'S02', watch: ['daniel', 'marek', 'daniel'], screen: SCREEN }, { scenario: 'S02', watch: ['marek', 'daniel'], screen: SCREEN }],
    ['no or a nonsense screen falls back to a laptop screen', { scenario: 'S02', watch: ['marek'], screen: { width: -1, height: 'tall' } }, { scenario: 'S02', watch: ['marek'], screen: SCREEN }],
    ['a person who is not in the scenario', { scenario: 'S02', watch: ['anna'] }, null],
    ['an unknown person', { scenario: 'S01', watch: ['mallory'] }, null],
    ['nobody watched', { scenario: 'S01', watch: [] }, null],
    ['an unknown scenario', { scenario: 'S09', watch: 'everyone' }, null],
    ['no body', null, null],
  ])('%s', (_, body, expected) => {
    expect(parseDemoRun(body)).toEqual(expected)
  })
})

describe('where the watched windows go', () => {
  it.each([
    ['one window takes the screen', 1, [{ x: 0, y: 0, width: 1440, height: 900 }]],
    [
      'three sit side by side',
      3,
      [
        { x: 0, y: 0, width: 480, height: 900 },
        { x: 480, y: 0, width: 480, height: 900 },
        { x: 960, y: 0, width: 480, height: 900 },
      ],
    ],
    [
      'five fill two rows',
      5,
      [
        { x: 0, y: 0, width: 480, height: 450 },
        { x: 480, y: 0, width: 480, height: 450 },
        { x: 960, y: 0, width: 480, height: 450 },
        { x: 0, y: 450, width: 480, height: 450 },
        { x: 480, y: 450, width: 480, height: 450 },
      ],
    ],
    ['none', 0, []],
  ])('%s', (_, count, expected) => {
    expect(demoWindows(count, SCREEN)).toEqual(expected)
  })
})

describe('the lines the runner prints', () => {
  it('reads back what was written', () => {
    const messages = [
      { kind: 'phase', phase: 'playing' },
      { kind: 'step', who: 'jonas', text: 'He chooses today 16:00' },
      { kind: 'step', who: null, text: 'Clock back to 10:00' },
      { kind: 'failed', error: 'Timed out' },
    ] as const
    expect(messages.map((m) => readAutopilotLine(autopilotLine(m)))).toEqual(messages)
  })

  it.each([
    ['the runner’s own log', 'Playwright launched'],
    ['broken JSON', 'autopilot:{"kind":'],
    ['an unknown phase', 'autopilot:{"kind":"phase","phase":"idle"}'],
    ['an unknown kind', 'autopilot:{"kind":"exit"}'],
  ])('ignores %s', (_, line) => {
    expect(readAutopilotLine(line)).toBeNull()
  })
})
