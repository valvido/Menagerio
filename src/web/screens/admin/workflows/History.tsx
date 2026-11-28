import { Link } from 'react-router'
import { diff, type RunStep } from '../../../../domain/workflows'
import { useLive } from '../../../live'
import { Attn, Button, Card, Chip, Mono, Panel, Pill, Tag, Text, type PillTone } from '../../../ui'
import { useAdmin } from '../data'
import { dayAndTime } from '../logic/time'
import type { Version, Versions } from './logic/versions'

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

/** Trying a draft and the real runs (design/screens/Flow-Run). Runs come from the workflow runtime; trying arrives with it too. */
export function RunsView({ workflowId, versions }: { workflowId: string; versions: Versions }) {
  const runs = useLive('workflow_runs', { filter: { workflow_id: workflowId }, order: { column: 'started_at', ascending: false } })
  const numberOf = new Map(versions.all.map((v) => [v.id, v.number]))
  const titleOf = (versionId: string, stepId: string) => versions.all.find((v) => v.id === versionId)?.workflow?.steps.find((s) => s.id === stepId)?.title ?? stepId

  return (
    <section aria-label="Runs" className="wf-history">
      <Attn className="wf-try" aria-labelledby="wf-try-title">
        <Mono size="sm" className="muted" id="wf-try-title">
          Try it · scenario
        </Mono>
        <div className="adm-row-8 adm-wrap">
          <Chip shape="pill" size="sm" disabled>
            S01 · heating
          </Chip>
          <Chip shape="pill" size="sm" disabled>
            S02 · late arrival
          </Chip>
          <Button size="sm" variant="primary" disabled>
            Play
          </Button>
        </div>
        <Text size="sm" tone="sec">
          Playing a draft against a scenario with simulated locks arrives with the workflow runtime.
        </Text>
      </Attn>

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
