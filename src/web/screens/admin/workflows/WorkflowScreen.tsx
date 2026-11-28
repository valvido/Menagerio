import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { AGENT_LEVELS, applyEdit, LEVELS, validate, type Edit } from '../../../../domain/workflows'
import { mayEditWorkflows } from '../../../../domain/teams'
import { useLive } from '../../../live'
import { Button, Display, Mono, Pill, SegmentedToggle, Text } from '../../../ui'
import { useAdmin } from '../data'
import { BuilderChat, type Proposal } from './BuilderChat'
import { Canvas } from './Canvas'
import { RunsView, VersionsView } from './History'
import { TRIGGER } from './logic/layout'
import { currentWorkflow, touchedSteps, versionLabel, versionsOf, type Unsaved } from './logic/versions'
import { FirstStep, SettingsPanel, StepPanel } from './StepPanel'
import { problemOf, workflowsApi } from './workflowsApi'
import './workflows.css'

type View = 'canvas' | 'versions' | 'runs'
const VIEWS: { value: View; label: string }[] = [
  { value: 'canvas', label: 'Canvas' },
  { value: 'versions', label: 'Versions' },
  { value: 'runs', label: 'Runs' },
]

/**
 * One workflow (design/screens/Flow-Build, Flow-Step, Flow-Run): the canvas
 * with the builder chat or a step's settings beside it, its versions and its
 * runs. Every change on the canvas is one edit, applied here first (so the
 * canvas cannot make a broken graph) and then saved through the server.
 */
export function WorkflowScreen() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { me } = useAdmin()
  const canEdit = mayEditWorkflows(me.desk)
  const rows = useLive('workflows', { filter: { id } })
  const versionRows = useLive('workflow_versions', { filter: { workflow_id: id } })
  const row = rows.rows[0]
  const versions = versionsOf(row ?? { id, live_version_id: null }, versionRows.rows)

  const [view, setView] = useState<View>('canvas')
  const [selected, setSelected] = useState<string | null>(null)
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [unsaved, setUnsaved] = useState<Unsaved | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // A description from "Build it" on the list: the builder chat sends it once; a reload must not send it again.
  const [ask] = useState(() => params.get('ask') ?? undefined)
  useEffect(() => {
    if (params.has('ask')) setParams({}, { replace: true })
  }, [params, setParams])

  const workflow = currentWorkflow(versions.shown, unsaved)
  const latest = useRef(workflow)
  useLayoutEffect(() => {
    latest.current = workflow
  })
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const inFlight = useRef(0)

  /** Applies edits on the canvas at once, then saves them in order. False: refused here or by the server. */
  const apply = useCallback(
    async (edits: Edit[]): Promise<boolean> => {
      if (!latest.current) return false
      const local = applyEdit(latest.current, edits)
      if (!local.ok) {
        setError(`That change would break the workflow: ${local.reason}.`)
        return false
      }
      setError(null)
      latest.current = local.workflow
      setUnsaved({ workflow: local.workflow, savedAt: null })
      inFlight.current++
      const saving = queue.current.then(() => workflowsApi.edit(id, edits))
      queue.current = saving.catch(() => undefined)
      const result = await saving
      inFlight.current--
      if (!result.ok) {
        setError(problemOf(result))
        setUnsaved(null)
        return false
      }
      if (inFlight.current === 0) setUnsaved({ workflow: result.saved.workflow, savedAt: result.saved.updatedAt })
      return true
    },
    [id],
  )
  const edit = (edits: Edit[]) => void apply(edits)

  async function act(run: () => Promise<{ ok: boolean } & object>, after?: () => void) {
    setBusy(true)
    setError(null)
    const result = await run()
    setBusy(false)
    if (!result.ok) setError(problemOf(result as never))
    else after?.()
  }

  if (!row) {
    return <Text tone="sec">{rows.loading ? 'Loading the workflow…' : 'This workflow does not exist (any more).'}</Text>
  }

  const shown = proposal?.workflow ?? workflow
  const issues = workflow ? validate(workflow) : []
  const making = versions.making
  const status = versionLabel(versions)
  const step = shown?.steps.find((s) => s.id === selected) ?? null
  const readOnly = !canEdit || proposal !== null

  return (
    <div className="wf-screen">
      <header className="wf-head">
        <div className="adm-stack-4 wf-grow">
          <Link to="/admin/workflows" className="t-sm muted">
            Workflows ›
          </Link>
          <div className="adm-row-8 adm-wrap">
            <Display size={32} as="h1">
              {row.name}
            </Display>
            <Pill tone={status.tone}>{status.label}</Pill>
          </div>
        </div>
        {workflow && (
          <div className="adm-stack-4">
            <Mono size="sm" className="muted">
              Agent level
            </Mono>
            <fieldset disabled={readOnly} className="wf-fieldset">
              <SegmentedToggle
                label="Agent level"
                size="sm"
                value={workflow.level}
                options={AGENT_LEVELS.map((l) => ({ value: l, label: LEVELS[l].label }))}
                onChange={(level) => edit([{ op: 'setLevel', level, timeBudgetSeconds: LEVELS[level].timeBudgetSeconds }])}
              />
            </fieldset>
          </div>
        )}
        <Button disabled title="Trying a draft against S01 or S02 arrives with the workflow runtime" onClick={() => setView('runs')}>
          Try it
        </Button>
        {canEdit && making?.status === 'waiting_for_approval' ? (
          <>
            <Button variant="brand" disabled={busy || making.issues.length > 0} onClick={() => void act(() => workflowsApi.decide(id, 'approve'))}>
              Approve v{making.number}
            </Button>
            <Button disabled={busy} onClick={() => void act(() => workflowsApi.decide(id, 'reject'), () => navigate('/admin/workflows'))}>
              Discard
            </Button>
          </>
        ) : (
          canEdit && (
            <Button
              variant="primary"
              disabled={busy || !making || issues.length > 0 || unsaved?.savedAt === null || proposal !== null}
              onClick={() => void act(() => workflowsApi.publish(id), () => setUnsaved(null))}
            >
              {making ? `Publish v${making.number}` : 'Published'}
            </Button>
          )
        )}
      </header>

      <div className="wf-bar">
        <SegmentedToggle label="View" size="sm" value={view} options={VIEWS} onChange={setView} />
        {making && issues.length > 0 && view === 'canvas' && (
          <Button size="sm" variant="ghost" onClick={() => setSelected(TRIGGER)}>
            {issues.length} {issues.length === 1 ? 'thing' : 'things'} to fix before publishing
          </Button>
        )}
        {error && (
          <Text role="alert" size="sm" className="ui-error">
            {error}
          </Text>
        )}
      </div>

      {view === 'versions' && (
        <VersionsView
          versions={versions}
          readOnly={!canEdit}
          busy={busy}
          onPublish={() => void act(() => workflowsApi.publish(id), () => setUnsaved(null))}
          onRollBack={(versionId) => void act(() => workflowsApi.rollBack(id, versionId))}
          onDecide={(decision) => void act(() => workflowsApi.decide(id, decision), decision === 'reject' ? () => navigate('/admin/workflows') : undefined)}
        />
      )}
      {view === 'runs' && <RunsView workflowId={id} versions={versions} />}
      {view === 'canvas' && shown && (
        <div className="wf-work">
          <div className="wf-canvas-col">
            <Canvas workflow={shown} selected={selected} onSelect={setSelected} touched={proposal ? touchedSteps(proposal.changes) : new Map()} issues={proposal ? [] : issues} />
            {shown.steps.length === 0 && canEdit && (
              <div className="wf-first">
                <FirstStep apply={edit} />
              </div>
            )}
          </div>
          {selected === TRIGGER && (
            <div className="wf-side-col">
              <Button size="sm" variant="ghost" className="wf-back" onClick={() => setSelected(null)}>
                Back to builder
              </Button>
              <SettingsPanel
                workflow={shown}
                name={row.name}
                issues={proposal ? [] : issues}
                apply={edit}
                rename={(name) => void act(() => workflowsApi.rename(id, name))}
                readOnly={readOnly}
                onSelect={setSelected}
              />
            </div>
          )}
          {step && <StepPanel workflow={shown} step={step} issues={proposal ? [] : issues} apply={edit} readOnly={readOnly} onClose={() => setSelected(null)} />}
          {/* Stays mounted behind a panel, so the conversation is still there on the way back. */}
          <div className="wf-side-col" hidden={selected === TRIGGER || step !== null}>
            <BuilderChat
              workflowId={id}
              proposal={proposal}
              onProposal={setProposal}
              onAccept={(p) => apply(p.edits)}
              readOnly={!canEdit}
              ask={ask}
            />
          </div>
        </div>
      )}
      {view === 'canvas' && !shown && <Text tone="sec">{versionRows.loading ? 'Loading…' : 'This workflow has no version to show.'}</Text>}
    </div>
  )
}
