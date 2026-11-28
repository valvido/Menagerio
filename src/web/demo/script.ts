// The demo player's script: what a scenario's steps do to the three screens it
// shows (the guest's chat, Guest Communication's case, the team's jobs). Plain
// data and one pure function, no React and no server: the player only shows
// what the app would do, nothing is written anywhere.
import type { CaseStatus, JobStatus, JobWaitingFor, Urgency } from '../ui'

/** The three screens side by side: the guest app, the admin dashboard, the team's app. */
export type DemoScreen = 'guest' | 'ops' | 'team'

export type DemoMessage = { from: 'guest' | 'agent' | 'human'; text: string }

export type DemoCase = { id: string; title: string; status: CaseStatus; urgency: Urgency; owner: string; note?: string }

export type DemoJob = {
  id: string
  title: string
  team: string
  status: JobStatus
  waitingFor?: JobWaitingFor | null
  /** Where the job stands, in a few words: "Booked for 16:00", "Sophie is on the way". */
  detail?: string
  /** The choices on a job that waits for a decision; `chosen` once someone chose. */
  options?: string[]
  chosen?: string
}

export type DemoAction =
  | { kind: 'say'; from: DemoMessage['from']; text: string }
  | { kind: 'typing' }
  | { kind: 'openCase'; case: DemoCase }
  | { kind: 'case'; id: string; patch: Partial<Omit<DemoCase, 'id'>> }
  | { kind: 'openJob'; job: DemoJob }
  | { kind: 'job'; id: string; patch: Partial<Omit<DemoJob, 'id'>> }
  /** A line on the case timeline, as Guest Communication reads it. */
  | { kind: 'log'; text: string }
  /** What the copilot suggests to the colleague who holds the case; null clears it. */
  | { kind: 'suggest'; text: string | null }

export type DemoStep = {
  /** Saturday's time in Berlin, "HH:MM". */
  at: string
  /** Who acts, as the caption names them: "Anna", "The agent", "Jonas". */
  who: string
  /** The screen this step happens on: the player points at it. */
  screen: DemoScreen
  caption: string
  do: DemoAction[]
}

export type DemoScenario = {
  id: string
  title: string
  /** One line for the picker. */
  summary: string
  /** Each screen's heading, e.g. guest: "Anna · guest app". */
  screens: Record<DemoScreen, string>
  steps: DemoStep[]
}

export type DemoState = {
  /** How many steps have played: 0 before the first. */
  played: number
  at: string | null
  screen: DemoScreen | null
  who: string | null
  caption: string | null
  messages: DemoMessage[]
  typing: boolean
  cases: DemoCase[]
  jobs: DemoJob[]
  log: { at: string; text: string }[]
  suggestion: string | null
}

const START: DemoState = { played: 0, at: null, screen: null, who: null, caption: null, messages: [], typing: false, cases: [], jobs: [], log: [], suggestion: null }

function act(state: DemoState, action: DemoAction, at: string): DemoState {
  switch (action.kind) {
    case 'say':
      // An answer ends the agent's typing.
      return { ...state, messages: [...state.messages, { from: action.from, text: action.text }], typing: action.from === 'guest' ? state.typing : false }
    case 'typing':
      return { ...state, typing: true }
    case 'openCase':
      return { ...state, cases: [...state.cases.filter((c) => c.id !== action.case.id), action.case] }
    case 'case':
      return { ...state, cases: state.cases.map((c) => (c.id === action.id ? { ...c, ...action.patch } : c)) }
    case 'openJob':
      return { ...state, jobs: [...state.jobs.filter((j) => j.id !== action.job.id), action.job] }
    case 'job':
      return { ...state, jobs: state.jobs.map((j) => (j.id === action.id ? { ...j, ...action.patch } : j)) }
    case 'log':
      return { ...state, log: [...state.log, { at, text: action.text }] }
    case 'suggest':
      return { ...state, suggestion: action.text }
  }
}

/**
 * What the screens show once the first `played` steps of a scenario have
 * happened. Always worked out from the start, so going back a step is the
 * same as playing one step less.
 */
export function stateAt(scenario: DemoScenario, played: number): DemoState {
  const steps = scenario.steps.slice(0, Math.max(0, Math.min(played, scenario.steps.length)))
  return steps.reduce<DemoState>(
    (state, step) => ({ ...step.do.reduce((s, a) => act(s, a, step.at), state), played: state.played + 1, at: step.at, screen: step.screen, who: step.who, caption: step.caption }),
    START,
  )
}

/** How long a step stays on screen before the next one plays: time to read its caption and what changed. */
export function stepDuration(step: DemoStep): number {
  const words = step.caption.split(/\s+/).length + step.do.reduce((n, a) => n + ('text' in a && a.text ? a.text.split(/\s+/).length : 0), 0)
  return Math.min(9000, Math.max(3000, 1500 + words * 220))
}
