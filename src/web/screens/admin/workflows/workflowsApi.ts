// Changing workflows: every write posts to the workflow routes
// (src/server/routes/workflows.ts). Reading is the live module's job.
import type { Change, Edit, Issue, Outcome, StepType, Trigger, Workflow, WorkflowRunStatus } from '../../../../domain/workflows'
import { supabase } from '../../../session'

export type BuilderTurn = { from: 'admin' | 'builder'; text: string }
export type BuilderAnswer =
  | { kind: 'edits'; text: string; edits: Edit[]; workflow: Workflow; changes: Change[] }
  | { kind: 'question'; text: string }
  | { kind: 'explanation'; text: string }

export type WorkflowError =
  | { error: 'edit_refused'; detail: string }
  | { error: 'not_ready'; issues: Issue[] }
  | { error: 'forbidden' | 'not_found' | 'invalid' | 'invalid_name' | 'no_draft' | 'not_waiting' | 'not_published' | 'signed_out' | 'unavailable' }

/** The scenarios a workflow can be tried against (server: src/server/workflow-try). */
export const TRY_SCENARIOS = [
  { value: 'S01', label: 'S01 · heating' },
  { value: 'S02', label: 'S02 · late arrival, dead lock' },
  { value: 'S02_lock_answers', label: 'S02 · lock answers' },
] as const
export type TryScenario = (typeof TRY_SCENARIOS)[number]['value']

/** What happened when the scenario played against the workflow. Nothing of it is kept. */
export type TryResult = {
  scenario: TryScenario
  followed: boolean
  status: WorkflowRunStatus | null
  path: { stepId: string; title: string; type: StepType | null; outcome: Outcome; label: string; at: string; summary?: string }[]
  waitingOn: { stepId: string; title: string } | null
  guestSaw: string[]
  caseStatus: string | null
  issues: Issue[]
}

export type Answer<T> = ({ ok: true } & T) | ({ ok: false } & WorkflowError)

async function post<T>(path: string, body: unknown, read: (json: never) => T, base = '/api/workflows'): Promise<Answer<T>> {
  const token = (await supabase.auth.getSession()).data.session?.access_token
  if (!token) return { ok: false, error: 'signed_out' }
  try {
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    })
    const json = await res.json().catch(() => ({}))
    if (res.ok) return { ok: true, ...read(json as never) }
    if (res.status === 401) return { ok: false, error: 'signed_out' }
    if (typeof json?.error === 'string') return { ok: false, ...json }
    return { ok: false, error: 'unavailable' }
  } catch {
    return { ok: false, error: 'unavailable' }
  }
}

const id = (workflowId: string) => `/${encodeURIComponent(workflowId)}`

export const workflowsApi = {
  create: (name: string, trigger?: Partial<Trigger>) => post('', { name, trigger }, (w: { id: string }) => ({ id: w.id })),
  rename: (workflowId: string, name: string) => post(`${id(workflowId)}/name`, { name }, () => ({})),
  /** Applies the edits to the draft and saves it; answers with the saved draft and when it was saved. */
  edit: (workflowId: string, edits: Edit[]) =>
    post(`${id(workflowId)}/draft`, { edits }, (r: { version: { id: string; workflow: Workflow; updatedAt: string } }) => ({ saved: r.version })),
  publish: (workflowId: string, note?: string) => post(`${id(workflowId)}/publish`, { note }, () => ({})),
  rollBack: (workflowId: string, versionId: string) => post(`${id(workflowId)}/roll-back`, { versionId }, () => ({})),
  decide: (workflowId: string, decision: 'approve' | 'reject') => post(`${id(workflowId)}/${decision}`, {}, (r: { workflow: { id: string } | null }) => ({ kept: r.workflow !== null })),
  ask: (workflowId: string, message: string, history: BuilderTurn[]) => post(`${id(workflowId)}/builder`, { message, history }, (answer: BuilderAnswer) => ({ answer })),
  /** Plays a scenario against the workflow as the canvas holds it (saved or not); nothing is kept. */
  tryIt: (scenario: TryScenario, workflow: Workflow) => post('', { scenario, workflow }, (result: TryResult) => ({ result }), '/api/workflow-try'),
}

/** What went wrong, in a sentence for the screen. */
export function problemOf(e: WorkflowError): string {
  switch (e.error) {
    case 'edit_refused':
      return `That change would break the workflow: ${e.detail}.`
    case 'not_ready':
      return `Not ready to publish: ${e.issues.length} ${e.issues.length === 1 ? 'thing' : 'things'} to fix.`
    case 'forbidden':
      return 'Only Guest Communication changes workflows.'
    case 'not_found':
      return 'This workflow no longer exists.'
    case 'invalid_name':
      return 'A workflow needs a name of at most 120 characters.'
    case 'no_draft':
      return 'There is no draft to publish.'
    case 'not_waiting':
      return 'Someone has already decided this draft.'
    case 'not_published':
      return 'Only a published version can be made live.'
    case 'signed_out':
      return 'Your session has ended. Sign in again.'
    case 'invalid':
      return 'The server did not accept that. Check it and try again.'
    case 'unavailable':
      return 'The server could not be reached. Try again.'
  }
}
