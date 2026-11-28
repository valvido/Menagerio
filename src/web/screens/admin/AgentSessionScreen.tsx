import { useMemo } from 'react'
import { useNavigate, useParams } from 'react-router'
import { ACTION_EVENTS, whyOff } from '../../../domain/agents'
import { Text } from '../../ui'
import { AgentSessionView, type LimitUse } from './AgentSessionView'
import { useAgents } from './agentData'
import { CaseWorkflow } from './CaseWorkflow'
import { useAdmin, useCaseThread } from './data'
import { heldBy } from './logic/caseActions'
import { sessionItems, undoableOn, usesByTool, type ActionEventRow } from './logic/agents'
import type { CaseRow } from './logic/cases'
import { useRun } from './useRun'

/** Agent-Session (design/screens/Agent-Session): watching one case the agent works on. */
export function AgentSessionScreen() {
  const { caseId } = useParams()
  const data = useAdmin()
  const c = data.cases.find((k) => k.id === caseId)
  if (!c) {
    return (
      <div className="agt-page">
        <Text tone="sec">{data.loading ? 'Loading the case…' : `There is no case ${caseId}.`}</Text>
      </div>
    )
  }
  return <Session key={c.id} c={c} />
}

function Session({ c }: { c: CaseRow }) {
  const data = useAdmin()
  const agents = useAgents()
  const thread = useCaseThread(c)
  const navigate = useNavigate()
  const { busy, error, run } = useRun()

  const stay = c.reservation_resource_id ? data.stays.get(c.reservation_resource_id) : undefined
  const items = useMemo(() => sessionItems(c.id, thread.messages, thread.events), [c.id, thread.messages, thread.events])
  const caseEvents = thread.events as ActionEventRow[]
  const caseJobIds = new Set(data.caseJobs.filter((l) => l.case_id === c.id).map((l) => l.job_id))
  const undoable = undoableOn(c.id, caseEvents, data.jobs.filter((j) => caseJobIds.has(j.id)))
  const held = agents.held.filter((h) => h.case_id === c.id && h.status === 'held')
  const live = agents.live.find((l) => l.c.id === c.id)
  const channel = live?.channel ?? 'chat'

  // Limits count per stay: the agent's calls on every case of this guest's stay.
  const stayCases = data.cases.filter((k) => k.reservation_resource_id === c.reservation_resource_id).map((k) => k.id)
  const uses = usesByTool([...agents.actions.filter((a) => a.case_id !== c.id), ...caseEvents], stayCases)
  const limits: LimitUse[] = agents.tools
    .filter((t) => t.max_per_stay !== null)
    .map((t) => ({ tool: t.tool, used: uses.get(t.tool) ?? 0, max: t.max_per_stay as number }))
  const jobs = caseEvents
    .filter((e) => e.kind === ACTION_EVENTS.called)
    .map((e) => (e.data as { undo?: { jobId?: string } } | null)?.undo?.jobId)
    .filter((id): id is string => typeof id === 'string')
  const messages = thread.messages.filter((m) => m.case_id === c.id && m.author_kind === 'agent' && m.visibility === 'guest' && m.draft_status === null).length

  const rule = [...thread.events].reverse().find((e) => e.kind === 'rule_followed')
  const told = thread.events.filter((e) => e.kind === 'agent_told').map((e) => e.summary)
  const why = [...(rule ? [rule.summary + (rule.why ? `: ${rule.why}` : '')] : []), ...(c.handover_note ? [`Handover note: ${c.handover_note}`] : []), ...told]

  const holder = heldBy(c, data.me.personId)
  const off = whyOff(
    { switches: agents.switches, tools: {}, case: { paused: c.agent_paused_at !== null, level: c.agent_level } },
    { trigger: 'guest_message', channel },
  )

  return (
    <AgentSessionView
      c={c}
      guest={stay?.guestName ?? 'Guest'}
      unit={stay?.unitName ?? ''}
      channel={channel}
      now={data.now}
      holder={holder === 'agent' ? 'agent' : holder === 'me' ? 'me' : (data.people.get(c.taken_over_by_id ?? '')?.name ?? 'A colleague')}
      off={off}
      items={items}
      held={held}
      undoable={undoable}
      why={why}
      limits={limits}
      sent={{ messages, jobs }}
      workflow={<CaseWorkflow caseId={c.id} />}
      busy={busy}
      error={error}
      onPause={() => void run({ type: 'agent.paused', caseId: c.id })}
      onResume={() => void run({ type: 'agent.resumed', caseId: c.id })}
      onUndo={() => void run({ type: 'action.undone', caseId: c.id })}
      onTakeOver={async () => {
        if (await run({ type: 'staff.tookOver', caseId: c.id })) navigate(`/admin/cases/${c.id}`)
      }}
      onApprove={(actionId, args) => void run({ type: 'action.approved', actionId, ...(args ? { args } : {}) })}
      onTell={(text, insteadOf) => void run({ type: 'agent.told', caseId: c.id, text, ...(insteadOf ? { insteadOf } : {}) })}
      onLevel={(level) => void run({ type: 'agent.levelSet', caseId: c.id, level })}
    />
  )
}
