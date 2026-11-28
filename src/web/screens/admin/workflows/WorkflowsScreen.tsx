import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { describeTrigger, LEVELS, TRIGGER_LABEL } from '../../../../domain/workflows'
import { mayEditWorkflows } from '../../../../domain/teams'
import { useLive } from '../../../live'
import { Attn, Button, ButtonLink, Card, Chip, Display, Icon, Input, Mono, Orb, Panel, Pill, Tag, Text } from '../../../ui'
import { useAdmin } from '../data'
import { actsSummary, nameFrom, runStats, versionLabel, versionsOf } from './logic/versions'
import { problemOf, workflowsApi } from './workflowsApi'
import './workflows.css'

/** Ways Arbio works today that have no workflow yet: one click puts the sentence in the builder. */
const STARTERS = [
  ['Early check-in', 'When a guest asks to check in early, check the cleaning plan and offer the earliest time.'],
  ['Stay longer', 'When a guest stays longer, remove the departure cleaning of the old booking and tell the cleaning partner.'],
  ['Wifi does not work', 'When the wifi does not work, ask the guest to restart the router, then open a check job for Property Management.'],
  ['Baby cot or item', 'When a guest asks for a baby cot, open a bring-an-item job for Property Management and tell the guest when it comes.'],
] as const

/** Workflows (design/screens/Flow-Home): every workflow, the ones the agent drafted, and a sentence to start a new one. */
export function WorkflowsScreen() {
  const { me, now } = useAdmin()
  const navigate = useNavigate()
  const workflows = useLive('workflows', { order: { column: 'name' } })
  const versions = useLive('workflow_versions')
  const runs = useLive('workflow_runs')
  const rules = useLive('rules', { filter: { status: 'active' }, order: { column: 'title' } })
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canEdit = mayEditWorkflows(me.desk)

  const rows = workflows.rows.map((w) => ({ row: w, versions: versionsOf(w, versions.rows), stats: runStats(runs.rows.filter((r) => r.workflow_id === w.id), now) }))
  const waiting = rows.filter((r) => r.versions.making?.status === 'waiting_for_approval')
  const live = rows.filter((r) => r.versions.live).length

  async function create(name: string, ask?: string) {
    setBusy(true)
    setError(null)
    const result = await workflowsApi.create(name)
    setBusy(false)
    if (!result.ok) return setError(problemOf(result))
    navigate(`/admin/workflows/${result.id}${ask ? `?ask=${encodeURIComponent(ask)}` : ''}`)
  }

  function build(event: FormEvent) {
    event.preventDefault()
    if (description.trim()) void create(nameFrom(description), description.trim())
  }

  async function discard(workflowId: string) {
    setBusy(true)
    const result = await workflowsApi.decide(workflowId, 'reject')
    setBusy(false)
    if (!result.ok) setError(problemOf(result))
  }

  return (
    <>
      <header className="adm-head">
        <div className="adm-stack-8">
          <Mono size="sm" className="muted">
            What the agent does, step by step · {live} live · {waiting.length} waiting for approval
          </Mono>
          <Display size={48} as="h1">
            Workflows
          </Display>
        </div>
        {canEdit && (
          <Button variant="primary" disabled={busy} onClick={() => void create('New workflow')}>
            New workflow
          </Button>
        )}
      </header>

      {error && (
        <Text role="alert" className="ui-error">
          {error}
        </Text>
      )}

      {canEdit && (
        <Attn as="section" aria-label="Start a workflow" className="wf-describe">
          <form className="wf-describe-form" onSubmit={build}>
            <Orb state="listen" size={44} />
            <Input
              label="Describe a workflow"
              hideLabel
              className="wf-grow"
              placeholder="When a guest is locked out, try a remote unlock, then the key box, then call maintenance"
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <Button type="submit" variant="brand" size="lg" disabled={busy || !description.trim()}>
              Build it
            </Button>
          </form>
        </Attn>
      )}

      <div className="adm-split">
        <section aria-label="All workflows" className="adm-wide wf-list-col">
          <Panel className="adm-table">
            <table className="wf-table">
              <thead>
                <tr className="mono-sm muted">
                  <th scope="col">Workflow</th>
                  <th scope="col">When it applies</th>
                  <th scope="col">Level</th>
                  <th scope="col">Acts on its own</th>
                  <th scope="col">Runs 7d</th>
                  <th scope="col">To a person</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ row, versions: v, stats }) => {
                  const shown = v.shown?.workflow ?? null
                  const status = versionLabel(v)
                  return (
                    <tr key={row.id} className="row">
                      <td>
                        <Link to={`/admin/workflows/${row.id}`} className="wf-name">
                          {row.name}
                        </Link>
                      </td>
                      <td className="t-sm sec" title={shown ? describeTrigger(shown) : undefined}>
                        {shown ? `${TRIGGER_LABEL[shown.trigger.event]}${shown.trigger.topic ? ` · ${shown.trigger.topic}` : ''}` : '–'}
                      </td>
                      <td>{shown && <Tag>{LEVELS[shown.level].label}</Tag>}</td>
                      <td className="t-sm sec">{actsSummary(shown)}</td>
                      <td className="mono-sm">{stats.runs}</td>
                      <td className="mono-sm">{stats.toPersonPercent === null ? '–' : `${stats.toPersonPercent}%`}</td>
                      <td>
                        <Pill tone={status.tone}>{v.live ? (v.making ? `live v${v.live.number} · draft` : 'live') : v.making?.status === 'waiting_for_approval' ? 'waiting' : v.making ? 'draft' : 'off'}</Pill>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {rows.length === 0 && <Text className="adm-empty" tone="sec">{workflows.loading ? 'Loading workflows…' : 'No workflows yet.'}</Text>}
          </Panel>
          {canEdit && (
            <div className="adm-stack-8">
              <Mono size="sm" className="muted">
                Start from how Arbio works today
              </Mono>
              <div className="adm-row-8 adm-wrap">
                {STARTERS.map(([label, sentence]) => (
                  <Chip key={label} size="sm" onClick={() => setDescription(sentence)}>
                    {label}
                  </Chip>
                ))}
              </div>
            </div>
          )}
        </section>

        <aside className="adm-side wf-aside" aria-label="Waiting and house rules">
          {waiting.length > 0 && (
            <Mono size="sm" className="muted">
              Drafted by the agent · waiting for approval
            </Mono>
          )}
          {waiting.map(({ row, versions: v }) => (
            <Card as="article" key={row.id} className="wf-card" aria-label={`${row.name}, waiting for approval`}>
              <Pill tone="needs">Waiting for approval</Pill>
              <Display size={20} as="h2">
                {row.name}
              </Display>
              <Text size="sm" tone="sec">
                No workflow fit{v.making?.drafted_from_case_id ? ` case ${v.making.drafted_from_case_id}` : ''}. The agent handled it freely and drafted these{' '}
                {v.making?.workflow?.steps.length ?? 0} steps from what it did.
              </Text>
              <div className="adm-row-8">
                <ButtonLink to={`/admin/workflows/${row.id}`} size="sm" variant="brand">
                  Review
                </ButtonLink>
                {canEdit && (
                  <Button size="sm" disabled={busy} onClick={() => void discard(row.id)}>
                    Discard
                  </Button>
                )}
              </div>
            </Card>
          ))}
          <Card className="wf-card" aria-labelledby="house-rules">
            <Mono size="sm" className="muted" id="house-rules">
              House rules · every workflow
            </Mono>
            <ul className="adm-plain adm-stack-8">
              {rules.rows.slice(0, 4).map((r) => (
                <li key={r.id} className="wf-house-rule t-sm">
                  <span className="wf-check" aria-hidden="true">
                    <Icon name="check" size={11} />
                  </span>
                  {r.title}
                </li>
              ))}
            </ul>
            <ButtonLink to="/admin/playbook" size="sm" variant="ghost">
              All {rules.rows.length} house rules
            </ButtonLink>
          </Card>
        </aside>
      </div>
    </>
  )
}
