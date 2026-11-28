import { describe, expect, it, vi } from 'vitest'
import { autopilotLine, type AutopilotMessage, type DemoRun } from '../../../domain/autopilot/index.ts'
import { createAutopilot, runnerProcess, type RunProcess } from '../index.ts'

// One run at a time, followed through the lines it prints. The runner stands
// in: the test prints its lines and ends it.

const RUN: DemoRun = { scenario: 'S01', watch: ['jonas'], screen: { width: 1440, height: 900 } }

function setup() {
  const runs: { print: (m: AutopilotMessage) => void; exit: (code: number) => void; stopped: boolean }[] = []
  const autopilot = createAutopilot({
    launch: () => {
      let line: (l: string) => void = () => {}
      let exit: (c: number | null) => void = () => {}
      const run = { print: (m: AutopilotMessage) => line(autopilotLine(m)), exit: (code: number) => exit(code), stopped: false }
      runs.push(run)
      const proc: RunProcess = {
        onLine: (l) => (line = l),
        onExit: (e) => (exit = e),
        stop: () => {
          run.stopped = true
        },
      }
      return proc
    },
  })
  return { autopilot, runs }
}

describe('the demo autopilot', () => {
  it('follows a run through its steps to the end', () => {
    const { autopilot, runs } = setup()
    autopilot.start(RUN, 'http://localhost:5173')
    runs[0].print({ kind: 'phase', phase: 'playing' })
    runs[0].print({ kind: 'step', who: 'jonas', text: 'He chooses today 16:00' })
    runs[0].print({ kind: 'phase', phase: 'done' })
    runs[0].exit(0)
    expect(autopilot.status()).toEqual({ phase: 'done', scenario: 'S01', watch: ['jonas'], steps: [{ who: 'jonas', text: 'He chooses today 16:00' }], error: null })
  })

  it('refuses a second run while one plays', () => {
    const { autopilot, runs } = setup()
    autopilot.start(RUN, 'http://localhost:5173')
    expect({ answer: autopilot.start({ ...RUN, scenario: 'S02' }, 'http://localhost:5173'), runs: runs.length }).toEqual({ answer: { ok: false, error: 'busy' }, runs: 1 })
  })

  it('a run that ends before the scenario is played has failed', () => {
    const { autopilot, runs } = setup()
    autopilot.start(RUN, 'http://localhost:5173')
    runs[0].exit(1)
    expect(autopilot.status()).toMatchObject({ phase: 'failed', error: expect.stringContaining('exit code 1') })
  })

  it('keeps the error the runner reported', () => {
    const { autopilot, runs } = setup()
    autopilot.start(RUN, 'http://localhost:5173')
    runs[0].print({ kind: 'failed', error: 'Timed out: the agent’s answer' })
    runs[0].exit(0)
    expect(autopilot.status()).toMatchObject({ phase: 'failed', error: 'Timed out: the agent’s answer' })
  })

  it('stop ends the run, and its late lines change nothing', () => {
    const { autopilot, runs } = setup()
    autopilot.start(RUN, 'http://localhost:5173')
    autopilot.stop()
    runs[0].print({ kind: 'phase', phase: 'done' })
    runs[0].exit(0)
    expect({ phase: autopilot.status().phase, stopped: runs[0].stopped }).toEqual({ phase: 'stopped', stopped: true })
  })

  it('a new run closes the windows of the finished one and starts fresh', () => {
    const { autopilot, runs } = setup()
    autopilot.start(RUN, 'http://localhost:5173')
    runs[0].print({ kind: 'step', who: 'jonas', text: 'old' })
    runs[0].print({ kind: 'phase', phase: 'done' })
    autopilot.start({ ...RUN, scenario: 'S02', watch: ['daniel'] }, 'http://localhost:5173')
    expect({ firstStopped: runs[0].stopped, status: autopilot.status() }).toEqual({
      firstStopped: true,
      status: { phase: 'preparing', scenario: 'S02', watch: ['daniel'], steps: [], error: null },
    })
  })
})

describe('a runner that cannot start', () => {
  it('fails the run instead of crashing the server', async () => {
    const autopilot = createAutopilot({ launch: runnerProcess({ cwd: '/no/such/folder/for/the/autopilot' }) })
    autopilot.start(RUN, 'http://localhost:5173')
    await vi.waitFor(() => expect(autopilot.status().phase).toBe('failed'))
    expect(autopilot.status().error).toMatch(/exit code none/)
  })

  it('fails the run when launching throws', () => {
    const autopilot = createAutopilot({
      launch: () => {
        throw new Error('EMFILE')
      },
    })
    expect({ started: autopilot.start(RUN, 'http://localhost:5173'), status: autopilot.status() }).toEqual({
      started: { ok: true },
      status: { phase: 'failed', scenario: 'S01', watch: ['jonas'], steps: [], error: 'The run could not start (EMFILE).' },
    })
  })
})
