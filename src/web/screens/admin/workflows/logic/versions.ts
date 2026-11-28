// Reading workflow rows for the Playbook's workflow screens. Plain data, no React.
import type { Tables } from '../../../../../domain/db.types'
import { ACTS_LABEL, STEP_TYPES, fromVersionColumns, validate, type Acts, type Change, type Issue, type Workflow } from '../../../../../domain/workflows'

export type WorkflowRow = Tables<'workflows'>
export type VersionRow = Tables<'workflow_versions'>
export type RunRow = Tables<'workflow_runs'>

export type Version = VersionRow & { workflow: Workflow | null; issues: Issue[] }

export function readVersion(row: VersionRow): Version {
  const parsed = fromVersionColumns(row)
  return parsed.ok
    ? { ...row, workflow: parsed.value, issues: validate(parsed.value) }
    : { ...row, workflow: null, issues: parsed.issues.map((message) => ({ code: 'field_invalid', message })) }
}

export type Versions = {
  /** Newest first. */
  all: Version[]
  live: Version | null
  /** The version in the making: an admin's draft, or one the agent drafted. */
  making: Version | null
  /** What the canvas shows: the version in the making, else the live one, else the newest published one. */
  shown: Version | null
}

/** The versions of one workflow, sorted, with the live one and the one in the making picked out. */
export function versionsOf(workflow: Pick<WorkflowRow, 'id' | 'live_version_id'>, rows: VersionRow[]): Versions {
  const all = rows
    .filter((r) => r.workflow_id === workflow.id)
    .sort((a, b) => b.number - a.number)
    .map(readVersion)
  const live = all.find((v) => v.id === workflow.live_version_id) ?? null
  const making = all.find((v) => v.status !== 'published') ?? null
  return { all, live, making, shown: making ?? live ?? all.find((v) => v.status === 'published') ?? null }
}

/** The header's status, e.g. "Draft v4 · live v3". */
export function versionLabel({ live, making }: Versions): { tone: 'wait' | 'needs' | 'done' | 'progress'; label: string } {
  if (making?.status === 'waiting_for_approval') return { tone: 'needs', label: `Drafted by the agent · v${making.number} waiting for approval` }
  if (making) return { tone: 'wait', label: `Draft v${making.number}${live ? ` · live v${live.number}` : ' · not live yet'}` }
  if (live) return { tone: 'done', label: `Live v${live.number}` }
  return { tone: 'progress', label: 'Off' }
}

/** "Acts on its own" in the list: what the steps that act on the world do, e.g. "2 run · 1 asks at night". */
export function actsSummary(workflow: Workflow | null): string {
  const acting = (workflow?.steps ?? []).filter((s) => STEP_TYPES[s.type].acts)
  if (acting.length === 0) return 'nothing acts'
  const counts = new Map<Acts, number>()
  for (const s of acting) counts.set(s.acts ?? 'runs', (counts.get(s.acts ?? 'runs') ?? 0) + 1)
  if (counts.size === 1 && counts.has('runs')) return 'all run'
  return [...counts].map(([acts, n]) => `${n} ${ACTS_LABEL[acts].toLowerCase()}`).join(' · ')
}

/** Runs started in the 7 days before `now`, and the share of those that went to a person, in whole percent (null: no runs). */
export function runStats(runs: Pick<RunRow, 'started_at' | 'status'>[], now: Date): { runs: number; toPersonPercent: number | null } {
  const since = now.getTime() - 7 * 24 * 3600_000
  const recent = runs.filter((r) => {
    const at = Date.parse(r.started_at)
    return at >= since && at <= now.getTime()
  })
  const toPerson = recent.filter((r) => r.status === 'handed_to_person').length
  return { runs: recent.length, toPersonPercent: recent.length ? Math.round((toPerson / recent.length) * 100) : null }
}

/** Which steps a proposal adds or changes, for the canvas to highlight. */
export function touchedSteps(changes: Change[]): Map<string, 'added' | 'changed'> {
  const touched = new Map<string, 'added' | 'changed'>()
  for (const c of changes) {
    if (!c.stepId || c.change === 'removed') continue
    if (c.change === 'added' || !touched.has(c.stepId)) touched.set(c.stepId, c.change)
  }
  return touched
}

/** A workflow's name from what the admin described: its first sentence, at most 60 characters. */
export function nameFrom(description: string): string {
  const first = description.trim().split(/(?<=[.!?])\s|\n/)[0].replace(/[.!?]+$/, '').trim()
  const name = first.length > 60 ? `${first.slice(0, 59).trimEnd()}…` : first
  return name ? `${name[0].toUpperCase()}${name.slice(1)}` : 'New workflow'
}

/**
 * An edit the canvas made before the server stored it: the workflow after the
 * edit, and when the server saved it (null: still on its way).
 */
export type Unsaved = { workflow: Workflow; savedAt: string | null }

/**
 * What the canvas shows: the canvas's own edit until the live row has caught
 * up with it (Realtime brings the saved row a moment after the answer),
 * otherwise the stored version.
 */
export function currentWorkflow(stored: Pick<Version, 'workflow' | 'updated_at'> | null, unsaved: Unsaved | null): Workflow | null {
  if (!unsaved) return stored?.workflow ?? null
  if (unsaved.savedAt === null || !stored) return unsaved.workflow
  return Date.parse(stored.updated_at) >= Date.parse(unsaved.savedAt) ? stored.workflow : unsaved.workflow
}
