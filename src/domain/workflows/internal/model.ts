// What a workflow version holds, how it is stored, and reading it back.
import { z } from 'zod'
import type { Database, Json } from '../../db.types.ts'
import {
  ACTS,
  AGENT_LEVELS,
  LEVELS,
  OUTCOMES,
  STEP_TYPE_NAMES,
  TRIGGER_EVENTS,
  type Acts,
  type AgentLevel,
  type Outcome,
  type StepFields,
  type StepType,
  type TriggerEvent,
} from './catalog.ts'

type Enums = Database['public']['Enums']
/** draft: an admin edits it · published: cases can run it · waiting_for_approval: the agent drafted it, an admin decides */
export type WorkflowStatus = Enums['workflow_status']
/** written: by an admin, in the canvas or the builder chat · drafted_by_agent: from a case no workflow fit */
export type WorkflowSource = Enums['workflow_source']
/** running (maybe waiting for an event or a time) · resolved · handed_to_person · stopped (a colleague took over, or the case closed) */
export type WorkflowRunStatus = Enums['workflow_run_status']

// The agent levels are a Postgres enum too: a migration that changes one breaks the build here.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
const levelsMatchTheDatabase: Same<AgentLevel, Enums['agent_level']> = true
void levelsMatchTheDatabase

type StepBase = {
  /** Unique in the workflow; outcomes point at it. Lower case letters, digits, _ and -. */
  id: string
  /** The node's name on the canvas, e.g. "Unlock the door". */
  title: string
  /** Where each outcome leads: a step id. */
  next: Partial<Record<Outcome, string>>
  /** Overrides the workflow's level, for steps where the model decides. */
  level?: AgentLevel
  /** For steps that act on the world; runs when not set. */
  acts?: Acts
}

/** One step. Its fields depend on its type; a draft may leave fields empty, `validate` says which are missing. */
export type Step = { [T in StepType]: StepBase & { type: T; fields: Partial<StepFields[T]> } }[StepType]

/** When a workflow applies: the kind of event, a topic, and a plain-language condition the agent checks. */
export type Trigger = {
  event: TriggerEvent
  /** A short tag for lists, e.g. "access" or "heating, water". May be empty. */
  topic: string
  /** e.g. "The guest cannot get into the apartment." */
  condition: string
}

/** Limits that code enforces in a run, whatever the model says. */
export type Limits = {
  unlocksPerStay: number
  /** The most compensation the agent may offer, in EUR. 0: none. */
  maxCompensationEur: number
  /** A run still going after this long hands the case to a person. */
  handToPersonAfterMinutes: number
}

/** The content of one workflow version: what the canvas edits and a run follows. */
export type Workflow = {
  trigger: Trigger
  level: AgentLevel
  /** How long the model may take per decision; a step that runs out ends timed_out. */
  timeBudgetSeconds: number
  limits: Limits
  /** The first step after the trigger; null while the workflow has no steps. */
  start: string | null
  steps: Step[]
}

export const DEFAULT_LIMITS: Limits = { unlocksPerStay: 2, maxCompensationEur: 0, handToPersonAfterMinutes: 30 }
export const TIME_BUDGET = { min: 1, max: 600 } as const
export const LIMIT_MAX: Limits = { unlocksPerStay: 10, maxCompensationEur: 1000, handToPersonAfterMinutes: 24 * 60 }

/** A new workflow with no steps yet. */
export function emptyWorkflow(trigger: Partial<Trigger> = {}): Workflow {
  return {
    trigger: { event: 'guest.said', topic: '', condition: '', ...trigger },
    level: 'balanced',
    timeBudgetSeconds: LEVELS.balanced.timeBudgetSeconds,
    limits: { ...DEFAULT_LIMITS },
    start: null,
    steps: [],
  }
}

export const STEP_ID = /^[a-z0-9_-]{1,40}$/

const fieldValue = z.union([z.string(), z.number(), z.array(z.string())])
const stepSchema = z.strictObject({
  id: z.string().regex(STEP_ID),
  type: z.enum(STEP_TYPE_NAMES as [StepType, ...StepType[]]),
  title: z.string().trim().min(1).max(120),
  fields: z.record(z.string(), fieldValue),
  next: z.partialRecord(z.enum(OUTCOMES), z.string().regex(STEP_ID)),
  level: z.enum(AGENT_LEVELS).optional(),
  acts: z.enum(ACTS).optional(),
})
export const triggerSchema = z.strictObject({
  event: z.enum(TRIGGER_EVENTS),
  topic: z.string().max(80),
  condition: z.string().max(1000),
})
const limitsSchema = z.strictObject({
  unlocksPerStay: z.number().int().min(0).max(LIMIT_MAX.unlocksPerStay),
  maxCompensationEur: z.number().int().min(0).max(LIMIT_MAX.maxCompensationEur),
  handToPersonAfterMinutes: z.number().int().min(1).max(LIMIT_MAX.handToPersonAfterMinutes),
})
const graphSchema = z.strictObject({
  start: z.string().regex(STEP_ID).nullable(),
  steps: z.array(stepSchema).max(100).refine((steps) => new Set(steps.map((s) => s.id)).size === steps.length, 'each step id once'),
})

/** A workflow_versions row, the columns that hold the workflow. */
export type VersionColumns = {
  trigger: Json
  graph: Json
  level: AgentLevel
  time_budget_seconds: number
  limits: Json
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; issues: string[] }

const issuesOf = (error: z.ZodError) => error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)

/**
 * Reads a workflow from its workflow_versions columns. Checks the shape only:
 * unknown fields or wrong field values are left for `validate` to report.
 * Limits missing from the row get their defaults.
 */
export function fromVersionColumns(row: VersionColumns): Parsed<Workflow> {
  const parsed = z
    .strictObject({
      trigger: triggerSchema,
      graph: graphSchema,
      level: z.enum(AGENT_LEVELS),
      timeBudgetSeconds: z.number().int().min(TIME_BUDGET.min).max(TIME_BUDGET.max),
      limits: limitsSchema,
    })
    .safeParse({
      trigger: row.trigger,
      graph: row.graph,
      level: row.level,
      timeBudgetSeconds: row.time_budget_seconds,
      limits: row.limits && typeof row.limits === 'object' && !Array.isArray(row.limits) ? { ...DEFAULT_LIMITS, ...row.limits } : row.limits,
    })
  if (!parsed.success) return { ok: false, issues: issuesOf(parsed.error) }
  const { graph, ...rest } = parsed.data
  return { ok: true, value: { ...rest, start: graph.start, steps: graph.steps as Step[] } }
}

/** The workflow_versions columns for a workflow. */
export function toVersionColumns(workflow: Workflow): VersionColumns {
  return {
    trigger: workflow.trigger,
    graph: { start: workflow.start, steps: workflow.steps } as unknown as Json,
    level: workflow.level,
    time_budget_seconds: workflow.timeBudgetSeconds,
    limits: workflow.limits,
  }
}

/** One finished step of a run, as workflow_runs.steps stores it. */
export type RunStep = {
  stepId: string
  outcome: Outcome
  at: string
  summary?: string
  /** The job an open_job step opened, for a later update_job step. */
  jobId?: string
}
