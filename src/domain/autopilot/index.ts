// The demo autopilot: Arbio's demo scenarios played end to end by a browser
// that signs in as each person and clicks through their part. Shared by the
// login page (what can be played, whose screen to watch) and the local server
// (which starts the run). Pure, no I/O.

export type DemoScenario = 'S01' | 'S02'
export type DemoPerson = 'marek' | 'anna' | 'camille' | 'jonas' | 'sophie' | 'daniel'

export const DEMO_PEOPLE: Record<DemoPerson, { name: string; role: string }> = {
  marek: { name: 'Marek', role: 'Guest Communication, drives the demo' },
  anna: { name: 'Anna', role: 'Guest, Lindenhof Loft 31' },
  camille: { name: 'Camille', role: 'Guest, Lindenhof Garden Flat 02' },
  jonas: { name: 'Jonas', role: 'Property Management Berlin' },
  sophie: { name: 'Sophie', role: 'Property Management, on call' },
  daniel: { name: 'Daniel', role: 'Guest, Lindenhof Studio 11' },
}

export type DemoScenarioInfo = { id: DemoScenario; title: string; minutes: number; people: DemoPerson[] }

/** Every scenario the autopilot plays, with the people who take part, in the order they appear. */
export const DEMO_SCENARIOS: DemoScenarioInfo[] = [
  { id: 'S01', title: 'The heating stops on a cold Saturday', minutes: 4, people: ['marek', 'anna', 'jonas', 'camille', 'sophie'] },
  { id: 'S02', title: 'Late arrival, and the door won’t open', minutes: 2, people: ['marek', 'sophie', 'daniel'] },
]

/** The screen the windows are laid out on, in CSS pixels (the login page sends window.screen's). */
export type DemoScreenSize = { width: number; height: number }

/** What to play and whose windows to show. The others still play their part, out of sight. */
export type DemoRun = { scenario: DemoScenario; watch: DemoPerson[]; screen: DemoScreenSize }

const DEFAULT_SCREEN: DemoScreenSize = { width: 1440, height: 900 }

/**
 * Reads a run request (POST /api/autopilot/run). `watch` is the people of the
 * scenario whose windows to show, or 'everyone'. Null when the scenario is
 * unknown, nobody is watched, or someone watched does not take part in it.
 */
export function parseDemoRun(body: unknown): DemoRun | null {
  if (!body || typeof body !== 'object') return null
  const { scenario: id, watch, screen } = body as Record<string, unknown>
  const scenario = DEMO_SCENARIOS.find((s) => s.id === id)
  if (!scenario) return null
  let people: DemoPerson[]
  if (watch === 'everyone') people = [...scenario.people]
  else if (Array.isArray(watch) && watch.length > 0 && watch.every((p) => scenario.people.includes(p as DemoPerson))) {
    // In the scenario's order, each once.
    people = scenario.people.filter((p) => watch.includes(p))
  } else return null
  return { scenario: scenario.id, watch: people, screen: screenSize(screen) }
}

function screenSize(value: unknown): DemoScreenSize {
  if (!value || typeof value !== 'object') return DEFAULT_SCREEN
  const { width, height } = value as Record<string, unknown>
  const ok = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 320 && n <= 10_000
  return ok(width) && ok(height) ? { width: Math.round(width), height: Math.round(height) } : DEFAULT_SCREEN
}

export type DemoWindow = { x: number; y: number; width: number; height: number }

/**
 * Where each watched person's window goes: side by side in one row up to
 * three, then in two rows, filling the screen. One window takes the screen.
 */
export function demoWindows(count: number, screen: DemoScreenSize): DemoWindow[] {
  if (count <= 0) return []
  const rows = count <= 3 ? 1 : 2
  const perRow = Math.ceil(count / rows)
  const width = Math.floor(screen.width / perRow)
  const height = Math.floor(screen.height / rows)
  return Array.from({ length: count }, (_, i) => ({
    x: (i % perRow) * width,
    y: Math.floor(i / perRow) * height,
    width,
    height,
  }))
}

/** Where a run stands, for the login page. */
export type AutopilotPhase = 'idle' | 'preparing' | 'playing' | 'done' | 'failed' | 'stopped'

export type AutopilotStep = { who: DemoPerson | null; text: string }

export type AutopilotStatus = {
  phase: AutopilotPhase
  scenario: DemoScenario | null
  watch: DemoPerson[]
  /** What happened so far, oldest first. */
  steps: AutopilotStep[]
  error: string | null
}

/**
 * One line the runner prints on its stdout. The server reads them to follow the
 * run. Lines without the prefix are the runner's own log.
 */
export type AutopilotMessage =
  | { kind: 'phase'; phase: 'preparing' | 'playing' | 'done' }
  | { kind: 'step'; who: DemoPerson | null; text: string }
  | { kind: 'failed'; error: string }

export const AUTOPILOT_PREFIX = 'autopilot:'

export function autopilotLine(message: AutopilotMessage): string {
  return `${AUTOPILOT_PREFIX}${JSON.stringify(message)}`
}

/** The message on one stdout line, or null for any other line. */
export function readAutopilotLine(line: string): AutopilotMessage | null {
  if (!line.startsWith(AUTOPILOT_PREFIX)) return null
  try {
    const m = JSON.parse(line.slice(AUTOPILOT_PREFIX.length)) as AutopilotMessage
    if (m.kind === 'phase' && ['preparing', 'playing', 'done'].includes(m.phase)) return m
    if (m.kind === 'step' && typeof m.text === 'string') return { kind: 'step', who: m.who ?? null, text: m.text }
    if (m.kind === 'failed' && typeof m.error === 'string') return m
    return null
  } catch {
    return null
  }
}
