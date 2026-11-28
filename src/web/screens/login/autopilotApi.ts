// The demo autopilot's controls (src/server/routes/autopilot.ts). The routes
// exist only on a local server started with WORLD=on: any other answer means
// there is no autopilot, and the login page shows no demo button.
import type { AutopilotStatus, DemoPerson, DemoScenario, DemoScenarioInfo } from '../../../domain/autopilot'

export type AutopilotState = { scenarios: DemoScenarioInfo[]; status: AutopilotStatus }

export type StartAnswer = { ok: true; status: AutopilotStatus } | { ok: false; error: 'busy' | 'unavailable'; status?: AutopilotStatus }

export const autopilot = {
  /** Null when this server has no autopilot. */
  async state(): Promise<AutopilotState | null> {
    try {
      const res = await fetch('/api/autopilot')
      if (!res.ok) return null
      const json = (await res.json()) as Partial<AutopilotState>
      return Array.isArray(json.scenarios) && json.status ? (json as AutopilotState) : null
    } catch {
      return null
    }
  },

  async start(scenario: DemoScenario, watch: DemoPerson[] | 'everyone'): Promise<StartAnswer> {
    try {
      const res = await fetch('/api/autopilot/run', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ scenario, watch, origin: window.location.origin, screen: { width: window.screen.availWidth, height: window.screen.availHeight } }),
      })
      const json = (await res.json().catch(() => ({}))) as { status?: AutopilotStatus }
      if (res.status === 409) return { ok: false, error: 'busy', status: json.status }
      if (!res.ok || !json.status) return { ok: false, error: 'unavailable' }
      return { ok: true, status: json.status }
    } catch {
      return { ok: false, error: 'unavailable' }
    }
  },

  async stop(): Promise<AutopilotStatus | null> {
    try {
      const res = await fetch('/api/autopilot/stop', { method: 'POST' })
      return res.ok ? ((await res.json()) as { status: AutopilotStatus }).status : null
    } catch {
      return null
    }
  },
}
