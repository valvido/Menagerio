// Workflows: what Guest Communication writes so the agent knows what to do in
// a case. This module keeps their versions: one draft (or one the agent
// drafted, waiting for approval) that only changes through `applyEdit`, and
// published versions that never change. New cases start the live version.
// Words follow GLOSSARY.md; see "Workflows" in jury-technical-documentation/ai-agent.md.
//
// The web reads workflows straight from Supabase (RLS, Realtime); every write
// goes through here. Each write locks the workflow's row, so two colleagues
// editing at once take turns and never lose an edit.
import { adminDeskOf, mayEditWorkflows } from '../../domain/teams/index.ts'
import {
  applyEdit,
  emptyWorkflow,
  fromVersionColumns,
  toVersionColumns,
  validate,
  type Edit,
  type Issue,
  type Trigger,
  type Workflow,
  type WorkflowSource,
  type WorkflowStatus,
} from '../../domain/workflows/index.ts'
import type { Pg, Tx } from '../postgres/index.ts'

/** The colleague who asks, from their verified access token (role admin). */
export type Editor = { personId: string; teamId: string }

export type VersionView = {
  id: string
  /** v1, v2… */
  number: number
  status: WorkflowStatus
  source: WorkflowSource
  /** What this version changed, in plain words. */
  note: string | null
  /** Null only when the stored row does not read as a workflow. */
  workflow: Workflow | null
  /** What keeps it from being published (validate). Empty: ready. */
  issues: Issue[]
  draftedFromCaseId: string | null
  createdById: string | null
  publishedById: string | null
  publishedAt: string | null
  updatedAt: string
}

export type WorkflowView = {
  id: string
  name: string
  ruleId: string | null
  /** The published version new cases start. Null: off. */
  liveVersionId: string | null
  /** Newest first. */
  versions: VersionView[]
}

export type Refusal =
  /** Not a Guest Communication colleague. */
  | { ok: false; reason: 'forbidden' }
  | { ok: false; reason: 'not_found' }
  /** A name that is empty or longer than 120 characters. */
  | { ok: false; reason: 'invalid_name' }
  /** applyEdit refused an edit: it would break the graph. Nothing was saved. */
  | { ok: false; reason: 'edit_refused'; detail: string }
  /** validate found issues: the version is not complete yet. */
  | { ok: false; reason: 'not_ready'; issues: Issue[] }
  /** There is no draft to publish. */
  | { ok: false; reason: 'no_draft' }
  /** No version waits for approval (any more): someone decided first, or it was edited into a draft. */
  | { ok: false; reason: 'not_waiting' }
  /** Only a published version can be made live again. */
  | { ok: false; reason: 'not_published' }

export type Result<T> = ({ ok: true } & T) | Refusal

export type Workflows = {
  /** Every workflow with its versions, by name. Staff only reads them, so this needs no editor. */
  list(): Promise<WorkflowView[]>
  read(workflowId: string): Promise<WorkflowView | null>
  /** A new workflow with an empty draft v1, optionally with when it applies. */
  create(by: Editor, input: { name: string; trigger?: Partial<Trigger> }): Promise<Result<{ workflow: WorkflowView }>>
  rename(by: Editor, workflowId: string, name: string): Promise<Result<{ workflow: WorkflowView }>>
  /**
   * Applies edits to the draft, all or nothing, and saves it. Without a draft,
   * a new one starts from the live version (or the newest published one). A
   * version waiting for approval becomes a draft once edited. The draft may be
   * incomplete; it can never hold a structure applyEdit refuses.
   */
  edit(by: Editor, workflowId: string, edits: Edit[]): Promise<Result<{ workflow: WorkflowView; version: VersionView }>>
  /** Publishes the draft and makes it live, only when validate finds nothing. */
  publish(by: Editor, workflowId: string, note?: string): Promise<Result<{ workflow: WorkflowView }>>
  /** Makes an older published version live again. Cases already running keep theirs. */
  rollBack(by: Editor, workflowId: string, versionId: string): Promise<Result<{ workflow: WorkflowView }>>
  /**
   * Approve (publish and make live, only when complete) or reject (discard) the
   * version the agent drafted. Rejecting the only version of a workflow removes
   * the workflow: workflow is then null.
   */
  decide(by: Editor, workflowId: string, decision: 'approve' | 'reject'): Promise<Result<{ workflow: WorkflowView | null }>>
}

type WorkflowRow = { id: string; name: string; rule_id: string | null; live_version_id: string | null }
type VersionRow = {
  id: string
  workflow_id: string
  number: number
  status: WorkflowStatus
  source: WorkflowSource
  note: string | null
  trigger: never
  graph: never
  level: Workflow['level']
  time_budget_seconds: number
  limits: never
  drafted_from_case_id: string | null
  created_by_id: string | null
  published_by_id: string | null
  published_at: Date | null
  updated_at: Date
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const refuse = <R extends Refusal['reason']>(reason: R) => ({ ok: false, reason }) as Extract<Refusal, { reason: R }>
const nameOk = (name: string) => name.trim().length >= 1 && name.trim().length <= 120

function versionView(row: VersionRow): VersionView {
  const parsed = fromVersionColumns(row)
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    source: row.source,
    note: row.note,
    workflow: parsed.ok ? parsed.value : null,
    issues: parsed.ok ? validate(parsed.value) : parsed.issues.map((message) => ({ code: 'field_invalid', message })),
    draftedFromCaseId: row.drafted_from_case_id,
    createdById: row.created_by_id,
    publishedById: row.published_by_id,
    publishedAt: row.published_at?.toISOString() ?? null,
    updatedAt: row.updated_at.toISOString(),
  }
}

const versionsOf = (tx: Tx, ids: string[]) =>
  tx<VersionRow[]>`select * from workflow_versions where workflow_id = any(${ids}::uuid[]) order by number desc`

async function viewsOf(tx: Tx, rows: WorkflowRow[]): Promise<WorkflowView[]> {
  const versions = await versionsOf(
    tx,
    rows.map((r) => r.id),
  )
  return rows.map((w) => ({
    id: w.id,
    name: w.name,
    ruleId: w.rule_id,
    liveVersionId: w.live_version_id,
    versions: versions.filter((v) => v.workflow_id === w.id).map(versionView),
  }))
}

async function readIn(tx: Tx, workflowId: string): Promise<WorkflowView | null> {
  const rows = await tx<WorkflowRow[]>`select id, name, rule_id, live_version_id from workflows where id = ${workflowId}`
  return rows[0] ? (await viewsOf(tx, rows))[0] : null
}

/**
 * What the canvas shows and edits change: the version in the making, else
 * what a new draft starts from (the live version, or the newest published one).
 */
export function editableOf(workflow: WorkflowView): Workflow | null {
  const making = workflow.versions.find((v) => v.status !== 'published')
  return making ? making.workflow : baseOf(workflow)
}

/** The version a draft starts from: the live one, or the newest published one. */
function baseOf(workflow: WorkflowView): Workflow | null {
  const published = workflow.versions.filter((v) => v.status === 'published')
  const from = published.find((v) => v.id === workflow.liveVersionId) ?? published[0]
  return from ? from.workflow : emptyWorkflow()
}

export function createWorkflows(deps: { pg: Pg }): Workflows {
  const { pg } = deps

  async function mayEdit(tx: Tx, by: Editor): Promise<boolean> {
    const [team] = await tx<{ name: string }[]>`select name from people where id = ${by.teamId} and type = 'Team'`
    return mayEditWorkflows(adminDeskOf(team?.name))
  }

  /**
   * Runs `fn` on the locked workflow, for an editor who may change it. Two
   * writes to one workflow take turns on its row lock.
   */
  function locked<T>(by: Editor, workflowId: string, fn: (tx: Tx, workflow: WorkflowView) => Promise<Result<T>>): Promise<Result<T>> {
    return pg.transaction(async (tx) => {
      if (!(await mayEdit(tx, by))) return refuse('forbidden')
      if (!UUID.test(workflowId)) return refuse('not_found')
      const [row] = await tx`select id from workflows where id = ${workflowId} for update`
      if (!row) return refuse('not_found')
      return fn(tx, (await readIn(tx, workflowId))!)
    })
  }

  const saveColumns = (tx: Tx, versionId: string, workflow: Workflow, status: WorkflowStatus) => {
    const c = toVersionColumns(workflow)
    return tx`
      update workflow_versions
      set status = ${status}, trigger = ${tx.json(c.trigger as never)}, graph = ${tx.json(c.graph as never)}, level = ${c.level},
          time_budget_seconds = ${c.time_budget_seconds}, limits = ${tx.json(c.limits as never)}
      where id = ${versionId}`
  }

  async function insertDraft(tx: Tx, workflowId: string, number: number, workflow: Workflow, by: Editor): Promise<string> {
    const c = toVersionColumns(workflow)
    const [row] = await tx<{ id: string }[]>`
      insert into workflow_versions (workflow_id, number, status, source, trigger, graph, level, time_budget_seconds, limits, created_by_id)
      values (${workflowId}, ${number}, 'draft', 'written', ${tx.json(c.trigger as never)}, ${tx.json(c.graph as never)}, ${c.level},
              ${c.time_budget_seconds}, ${tx.json(c.limits as never)}, ${by.personId})
      returning id`
    return row.id
  }

  /** Publishes a version and makes it live. */
  async function goLive(tx: Tx, workflowId: string, versionId: string, by: Editor, note: string | undefined) {
    await tx`
      update workflow_versions
      set status = 'published', published_at = now(), published_by_id = ${by.personId}, note = coalesce(${note?.trim() || null}, note)
      where id = ${versionId}`
    await tx`update workflows set live_version_id = ${versionId} where id = ${workflowId}`
  }

  return {
    list: () =>
      pg.transaction(async (tx) => viewsOf(tx, await tx<WorkflowRow[]>`select id, name, rule_id, live_version_id from workflows order by name`)),

    read: (workflowId) => (UUID.test(workflowId) ? pg.transaction((tx) => readIn(tx, workflowId)) : Promise.resolve(null)),

    create: (by, input) =>
      pg.transaction(async (tx) => {
        if (!(await mayEdit(tx, by))) return refuse('forbidden')
        if (!nameOk(input.name)) return refuse('invalid_name')
        const start = applyEdit(emptyWorkflow(), { op: 'setTrigger', trigger: input.trigger ?? {} })
        if (!start.ok) return { ok: false, reason: 'edit_refused', detail: start.reason }
        const [row] = await tx<{ id: string }[]>`insert into workflows (name) values (${input.name.trim()}) returning id`
        await insertDraft(tx, row.id, 1, start.workflow, by)
        return { ok: true, workflow: (await readIn(tx, row.id))! }
      }),

    rename: (by, workflowId, name) =>
      locked<{ workflow: WorkflowView }>(by, workflowId, async (tx) => {
        if (!nameOk(name)) return refuse('invalid_name')
        await tx`update workflows set name = ${name.trim()} where id = ${workflowId}`
        return { ok: true, workflow: (await readIn(tx, workflowId))! }
      }),

    edit: (by, workflowId, edits) =>
      locked<{ workflow: WorkflowView; version: VersionView }>(by, workflowId, async (tx, current) => {
        const editing = current.versions.find((v) => v.status !== 'published')
        const base = editing ? editing.workflow : baseOf(current)
        if (!base) return { ok: false, reason: 'edit_refused', detail: 'the stored version does not read as a workflow' }
        const result = applyEdit(base, edits)
        if (!result.ok) return { ok: false, reason: 'edit_refused', detail: result.reason }
        const versionId = editing
          ? (await saveColumns(tx, editing.id, result.workflow, 'draft'), editing.id)
          : await insertDraft(tx, workflowId, (current.versions[0]?.number ?? 0) + 1, result.workflow, by)
        const workflow = (await readIn(tx, workflowId))!
        return { ok: true, workflow, version: workflow.versions.find((v) => v.id === versionId)! }
      }),

    publish: (by, workflowId, note) =>
      locked<{ workflow: WorkflowView }>(by, workflowId, async (tx, current) => {
        const draft = current.versions.find((v) => v.status === 'draft')
        if (!draft) return refuse('no_draft')
        if (draft.issues.length > 0) return { ok: false, reason: 'not_ready', issues: draft.issues }
        await goLive(tx, workflowId, draft.id, by, note)
        return { ok: true, workflow: (await readIn(tx, workflowId))! }
      }),

    rollBack: (by, workflowId, versionId) =>
      locked<{ workflow: WorkflowView }>(by, workflowId, async (tx, current) => {
        const target = current.versions.find((v) => v.id === versionId)
        if (!target) return refuse('not_found')
        if (target.status !== 'published') return refuse('not_published')
        await tx`update workflows set live_version_id = ${target.id} where id = ${workflowId}`
        return { ok: true, workflow: (await readIn(tx, workflowId))! }
      }),

    decide: (by, workflowId, decision) =>
      locked<{ workflow: WorkflowView | null }>(by, workflowId, async (tx, current) => {
        const waiting = current.versions.find((v) => v.status === 'waiting_for_approval')
        if (!waiting) return refuse('not_waiting')
        if (decision === 'approve') {
          if (waiting.issues.length > 0) return { ok: false, reason: 'not_ready', issues: waiting.issues }
          await goLive(tx, workflowId, waiting.id, by, undefined)
          return { ok: true, workflow: (await readIn(tx, workflowId))! }
        }
        await tx`delete from workflow_versions where id = ${waiting.id}`
        if (current.versions.length === 1) {
          await tx`delete from workflows where id = ${workflowId}`
          return { ok: true, workflow: null }
        }
        return { ok: true, workflow: (await readIn(tx, workflowId))! }
      }),
  }
}
