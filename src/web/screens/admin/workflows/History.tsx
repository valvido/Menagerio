import { useState } from 'react'
import { Link } from 'react-router'
import { diff, type RunStep, type Workflow } from '../../../../domain/workflows'
import { useLive } from '../../../live'
import { Attn, Button, Card, Chip, Mono, Panel, Pill, Tag, Text, type PillTone } from '../../../ui'
import { useAdmin } from '../data'
import { dayAndTime } from '../logic/time'
import type { Version, Versions } from './logic/versions'
import { problemOf, TRY_SCENARIOS, workflowsApi, type TryResult, type TryScenario } from './workflowsApi'

const STATUS: Record<Version['status'], { tone: PillTone; label: string }> = {
  draft: { tone: 'wait', label: 'Draft' },
  published: { tone: 'done', label: 'Published' },
  waiting_for_approval: { tone: 'needs', label: 'Waiting for approval' },
}

/** Every version of the workflow: publish the draft, approve the agent's, make an older one live again. */
export function VersionsView({
  versions,
  readOnly,
  busy,
  onPublish,
  onRollBack,
  onDecide,
}: {
  versions: Versions
  readOnly: boolean
  busy: boolean
  onPublish: () => void
  onRollBack: (versionId: string) => void
  onDecide: (decision: 'approve' | 'reject') => void
}) {
  const { people } = useAdmin()
  const nameOf = (id: string | null) => (id ? (people.get(id)?.name ?? 'a colleague') : 'the agent')
  return (
    <section aria-label="Versions" className="wf-history">
      <ol className="adm-plain adm-stack-8">
        {versions.all.map((v) => {
          const isLive = v.id === versions.live?.id
          const changes = v === versions.making && v.workflow && versions.live?.workflow ? diff(versions.live.workflow, v.workflow) : []
          return (
            <li key={v.id}>
              <Card as="article" className="wf-version" aria-label={`Version ${v.number}`}>
                <div className="adm-between adm-wrap">
                  <div className="adm-row-8 adm-wrap">
                    <Tag>v{v.number}</Tag>
                    <Pill tone={STATUS[v.status].tone}>{STATUS[v.status].label}</Pill>
                    {isLive && <Pill tone="agent">Live</Pill>}
                    <Text size="sm" tone="muted">
                      {v.source === 'drafted_by_agent' ? `Drafted by the agent${v.drafted_from_case_id ? ` from ${v.drafted_from_case_id}` : ''}` : `Written by ${nameOf(v.created_by_id)}`}
                      {v.published_at && ` · published ${dayAndTime(new Date(v.published_at))} by ${nameOf(v.published_by_id)}`}
                    </Text>
                  </div>
                  {!readOnly && (
                    <div className="adm-row-8">
                      {v.status === 'published' && !isLive && (
                        <Button size="sm" disabled={busy} onClick={() => onRollBack(v.id)}>
                          Make live again
                        </Button>
                      )}
                      {v.status === 'draft' && (
                        <Button size="sm" variant="primary" disabled={busy || v.issues.length > 0} onClick={onPublish}>
                          Publish v{v.number}
                        </Button>
                      )}
                      {v.status === 'waiting_for_approval' && (
                        <>
                          <Button size="sm" variant="brand" disabled={busy || v.issues.length > 0} onClick={() => onDecide('approve')}>
                            Approve
                          </Button>
                          <Button size="sm" disabled={busy} onClick={() => onDecide('reject')}>
                            Discard
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                </div>
                {v.note && <Text size="sm">{v.note}</Text>}
                {v.status !== 'published' && v.issues.length > 0 && (
                  <Text size="sm" tone="sec">
                    {v.issues.length} {v.issues.length === 1 ? 'thing' : 'things'} to fix before publishing.
                  </Text>
                )}
                {changes.length > 0 && (
                  <details>
                    <summary className="t-sm">
                      {changes.length} {changes.length === 1 ? 'change' : 'changes'} from live v{versions.live!.number}
                    </summary>
                    <ul className="adm-plain adm-stack-4 wf-changes">
                      {changes.map((c, i) => (
                        <li key={i} className="t-sm">
                          <span style={{ fontWeight: 500 }}>{c.what}</span>{' '}
                          <span className="sec">
                            {c.before && <s>{c.before}</s>} → {c.after ?? 'removed'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </Card>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

const RUN_STATUS: Record<string, { tone: PillTone; label: string }> = {
  running: { tone: 'progress', label: 'Running' },
  resolved: { tone: 'done', label: 'Resolved' },
  handed_to_person: { tone: 'needs', label: 'Handed to a person' },
  stopped: { tone: 'wait', label: 'Stopped' },
}

/** Trying the workflow against a scenario, and the real runs (design/screens/Flow-Run). */
export function RunsView({ workflowId, versions, workflow }: { workflowId: string; versions: Versions; workflow: Workflow | null }) {
  const runs = useLive('workflow_runs', { filter: { workflow_id: workflowId }, order: { column: 'started_at', ascending: false } })
  const numberOf = new Map(versions.all.map((v) => [v.id, v.number]))
  const titleOf = (versionId: string, stepId: string) => versions.all.find((v) => v.id === versionId)?.workflow?.steps.find((s) => s.id === stepId)?.title ?? stepId

  return (
    <section aria-label="Runs" className="wf-history">
      <TryIt workflow={workflow} />

      <Mono size="sm" className="muted">
        Real runs
      </Mono>
      <Panel className="adm-table">
        {runs.rows.length === 0 ? (
          <Text className="adm-empty" tone="sec">
            {runs.loading ? 'Loading runs…' : 'No case has followed this workflow yet. Each case that does shows here, step by step.'}
          </Text>
        ) : (
          <ol className="adm-plain">
            {runs.rows.map((run) => {
              const steps = (Array.isArray(run.steps) ? run.steps : []) as RunStep[]
              const status = RUN_STATUS[run.status] ?? { tone: 'wait', label: run.status }
              return (
                <li key={run.id} className="row wf-run">
                  <details>
                    <summary className="wf-run-head">
                      <span className="mono-sm">{dayAndTime(new Date(run.started_at))}</span>
                      <Link to={`/admin/cases/${run.case_id}`} className="t-sm">
                        {run.case_id}
                      </Link>
                      <Tag>v{numberOf.get(run.version_id) ?? '?'}</Tag>
                      <Pill tone={status.tone}>{status.label}</Pill>
                    </summary>
                    <ol className="wf-run-steps">
                      {steps.map((s, i) => (
                        <li key={i} className="t-sm">
                          <span className="mono-sm muted">{dayAndTime(new Date(s.at))}</span> {titleOf(run.version_id, s.stepId)} · {s.outcome.replace('_', ' ')}
                          {s.summary && <span className="sec"> · {s.summary}</span>}
                        </li>
                      ))}
                      {run.current_step_id && <li className="t-sm">Now at {titleOf(run.version_id, run.current_step_id)}</li>}
                    </ol>
                  </details>
                </li>
              )
            })}
          </ol>
        )}
      </Panel>
    </section>
  )
}

const TRY_STATUS: Record<string, string> = {
  running: 'still running at the end of the scenario',
  resolved: 'resolved the case',
  handed_to_person: 'handed the case to a person',
  stopped: 'stopped',
}

/** Plays S01 or S02 with the scripted guest and simulated locks against the workflow as it stands on the canvas. */
function TryIt({ workflow }: { workflow: Workflow | null }) {
  const [scenario, setScenario] = useState<TryScenario>('S02')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<TryResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function play() {
    if (!workflow) return
    setBusy(true)
    setError(null)
    const answer = await workflowsApi.tryIt(scenario, workflow)
    setBusy(false)
    if (answer.ok) setResult(answer.result)
    else {
      setResult(null)
      setError(problemOf(answer))
    }
  }

  return (
    <Attn className="wf-try" aria-labelledby="wf-try-title">
      <Mono size="sm" className="muted" id="wf-try-title">
        Try it · scenario
      </Mono>
      <div className="adm-row-8 adm-wrap" role="group" aria-label="Scenario">
        {TRY_SCENARIOS.map((s) => (
          <Chip key={s.value} shape="pill" size="sm" selected={scenario === s.value} onClick={() => setScenario(s.value)}>
            {s.label}
          </Chip>
        ))}
        <Button size="sm" variant="primary" disabled={busy || !workflow} onClick={() => void play()}>
          {busy ? 'Playing…' : 'Play'}
        </Button>
      </div>
      <Text size="sm" tone="sec">
        Plays the scenario with a scripted guest and simulated locks against the workflow as it stands now, saved or not. Nothing is kept.
      </Text>
      {error && (
        <Text size="sm" role="alert">
          {error}
        </Text>
      )}
      {result && (
        <div className="adm-stack-4" aria-live="polite">
          <Text size="sm">
            {!result.followed
              ? 'The agent did not pick this workflow for this scenario: its trigger does not apply.'
              : `The workflow ${TRY_STATUS[result.status ?? ''] ?? 'did not start'}${result.waitingOn ? `, waiting at ${result.waitingOn.title}` : ''}.`}
          </Text>
          {result.path.length > 0 && (
            <ol className="wf-run-steps">
              {result.path.map((s, i) => (
                <li key={i} className="t-sm">
                  {s.title} · {s.label}
                  {s.summary && <span className="sec"> · {s.summary}</span>}
                </li>
              ))}
            </ol>
          )}
          {result.guestSaw.length > 0 && (
            <details>
              <summary className="t-sm">What the guest read ({result.guestSaw.length})</summary>
              <ol className="wf-run-steps">
                {result.guestSaw.map((line, i) => (
                  <li key={i} className="t-sm sec">
                    {line}
                  </li>
                ))}
              </ol>
            </details>
          )}
          {result.issues.length > 0 && (
            <Text size="sm" tone="sec">
              Tried anyway; {result.issues.length} {result.issues.length === 1 ? 'thing keeps' : 'things keep'} it from being published.
            </Text>
          )}
        </div>
      )}
    </Attn>
  )
}
