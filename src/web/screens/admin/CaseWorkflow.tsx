// The workflow a case follows (package 12a): its run, step by step, with how
// each step ended and the step it is on now. Reads workflow_runs and the
// version it is pinned to, live, like the rest of the admin data.
import { fromVersionColumns, outcomeLabel, type RunStep, type VersionColumns } from '../../../domain/workflows'
import { useLive } from '../../live'
import { Display, Mono, Panel, Text } from '../../ui'
import { clockTime } from './logic/time'

const STATUS: Record<string, string> = {
  running: 'Running',
  resolved: 'Resolved the case',
  handed_to_person: 'Handed to a person',
  stopped: 'Stopped',
}

export function CaseWorkflow({ caseId }: { caseId: string }) {
  const runs = useLive('workflow_runs', { filter: { case_id: caseId }, order: { column: 'started_at' } })
  const run = runs.rows.at(-1)
  const versions = useLive('workflow_versions', { filter: { id: run?.version_id ?? '' }, enabled: Boolean(run) })
  const workflows = useLive('workflows', { filter: { id: run?.workflow_id ?? '' }, enabled: Boolean(run) })
  if (!run) return null

  const version = versions.rows[0]
  const parsed = version ? fromVersionColumns(version as unknown as VersionColumns) : null
  const steps = parsed?.ok ? parsed.value.steps : []
  const stepOf = (id: string) => steps.find((s) => s.id === id)
  const done = (run.steps as unknown as RunStep[]) ?? []
  const current = run.current_step_id ? stepOf(run.current_step_id) : undefined

  return (
    <section aria-labelledby="case-workflow" className="adm-side-section adm-stack-8">
      <div className="adm-between">
        <Display size={20} as="h2" id="case-workflow" style={{ fontSize: 15, fontWeight: 600 }}>
          Workflow
        </Display>
        <Mono size="sm" className="muted">
          {STATUS[run.status] ?? run.status}
        </Mono>
      </div>
      <Panel className="adm-job-nested adm-stack-8" style={{ padding: 12 }}>
        <Text size="sm" style={{ fontWeight: 500 }}>
          {workflows.rows[0]?.name ?? 'Workflow'}
          {version ? ` · v${version.number}` : ''}
        </Text>
        <ol className="adm-stack-4" aria-label="Steps of the workflow run" style={{ margin: 0, paddingLeft: 18 }}>
          {done.map((s, i) => {
            const step = stepOf(s.stepId)
            return (
              <li key={`${s.stepId}-${i}`}>
                <Text size="sm">
                  {step?.title ?? s.stepId}: <strong>{step ? outcomeLabel(step.type, s.outcome) : s.outcome}</strong>
                </Text>{' '}
                <Text size="xs" tone="muted">
                  {clockTime(s.at)}
                </Text>
              </li>
            )
          })}
          {current && (
            <li aria-current="step">
              <Text size="sm">
                {current.title}: <em>{run.waiting_until ? `waiting until ${clockTime(run.waiting_until)}` : 'now'}</em>
              </Text>
            </li>
          )}
        </ol>
      </Panel>
    </section>
  )
}
