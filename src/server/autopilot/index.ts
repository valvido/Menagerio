// The demo autopilot: starts one run of a demo scenario (a browser that signs
// in as each person and plays their part, scripts/autopilot/run.ts) and
// follows it through the lines the run prints. One run at a time: the
// scenarios move the server's one clock and world.
//
// Only for a local demo: main.ts mounts it when WORLD=on, never on Vercel.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { readAutopilotLine, type AutopilotStatus, type DemoRun } from '../../domain/autopilot/index.ts'

/** A started run: the lines it prints, when it ends, and how to end it early. */
export type RunProcess = {
  onLine(listener: (line: string) => void): void
  onExit(listener: (code: number | null) => void): void
  stop(): void
}

/** Starts the runner for one run. The real one is `runnerProcess`; tests hand in a fake. */
export type Launch = (run: DemoRun, origin: string) => RunProcess

export type Autopilot = {
  status(): AutopilotStatus
  /** Starts a run. Refused while another one prepares or plays. */
  start(run: DemoRun, origin: string): { ok: true } | { ok: false; error: 'busy' }
  /** Ends the current run and closes its windows. A run that finished keeps its windows open until then. */
  stop(): void
}

const IDLE: AutopilotStatus = { phase: 'idle', scenario: null, watch: [], steps: [], error: null }

export function createAutopilot(deps: { launch: Launch }): Autopilot {
  let status: AutopilotStatus = IDLE
  let current: RunProcess | null = null
  const active = () => status.phase === 'preparing' || status.phase === 'playing'

  return {
    status: () => status,

    start(run, origin) {
      if (active()) return { ok: false, error: 'busy' }
      // The windows of a finished run close before the next one opens.
      current?.stop()
      status = { phase: 'preparing', scenario: run.scenario, watch: run.watch, steps: [], error: null }
      let proc: RunProcess
      try {
        proc = deps.launch(run, origin)
      } catch (error) {
        status = { ...status, phase: 'failed', error: `The run could not start (${error instanceof Error ? error.message : String(error)}).` }
        return { ok: true }
      }
      current = proc
      proc.onLine((line) => {
        if (current !== proc) return
        const m = readAutopilotLine(line)
        if (!m) return
        if (m.kind === 'step') status = { ...status, steps: [...status.steps, { who: m.who, text: m.text }] }
        else if (m.kind === 'failed') status = { ...status, phase: 'failed', error: m.error }
        else if (active()) status = { ...status, phase: m.phase }
      })
      proc.onExit((code) => {
        if (current !== proc) return
        current = null
        if (active()) status = { ...status, phase: 'failed', error: `The run ended before the scenario was played (exit code ${code ?? 'none'}).` }
      })
      return { ok: true }
    },

    stop() {
      const proc = current
      current = null
      if (active()) status = { ...status, phase: 'stopped' }
      proc?.stop()
    },
  }
}

/**
 * Runs scripts/autopilot/run.ts with tsx, in its own process group so a stop
 * ends the runner and the browsers it opened.
 */
export function runnerProcess(options: { cwd?: string } = {}): Launch {
  return (run, origin) => {
    const child = spawn('npx', ['tsx', 'scripts/autopilot/run.ts', JSON.stringify({ ...run, origin })], {
      cwd: options.cwd ?? process.cwd(),
      env: process.env,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    // A runner that never started (npx missing, too many open files) emits
    // 'error' and maybe no 'exit': it ends the run as failed instead of
    // crashing the server with an unhandled 'error'.
    const exited: ((code: number | null) => void)[] = []
    let ended = false
    const end = (code: number | null) => {
      if (ended) return
      ended = true
      for (const listener of exited) listener(code)
    }
    child.on('exit', end)
    child.on('error', (error) => {
      console.error(`[autopilot] the runner failed: ${error.message}`)
      end(null)
    })
    const lines = createInterface({ input: child.stdout! })
    // The runner's own log goes to the server's log.
    child.stderr!.on('data', (chunk: Buffer) => process.stderr.write(`[autopilot] ${chunk}`))
    return {
      onLine: (listener) =>
        lines.on('line', (line) => {
          if (!line.startsWith('autopilot:')) console.log(`[autopilot] ${line}`)
          listener(line)
        }),
      onExit: (listener) => exited.push(listener),
      stop: () => {
        if (child.exitCode !== null || !child.pid) return
        try {
          process.kill(-child.pid, 'SIGTERM')
        } catch {
          child.kill('SIGTERM')
        }
      },
    }
  }
}
