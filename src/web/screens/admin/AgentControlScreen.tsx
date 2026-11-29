import { useMemo } from 'react'
import { AgentControlView, CircuitCaseTimeline, type CaseLabel } from './AgentControlView'
import { useAgents } from './agentData'
import { useAdmin, useCaseThread } from './data'
import { buildCircuitBranches, type CircuitBranch } from './logic/agentCircuit'
import { sessionItems } from './logic/agents'
import { useRun } from './useRun'

/** Agents (Obsidian Macro 3D Circuit Overview): live agent branches, Helios supervisor & controls. */
export function AgentControlScreen() {
  const data = useAdmin()
  const agents = useAgents()
  const { busy, error, run } = useRun()

  const labels = useMemo(() => {
    const map = new Map<string, CaseLabel>()
    for (const c of data.cases) {
      const stay = c.reservation_resource_id ? data.stays.get(c.reservation_resource_id) : undefined
      map.set(c.id, { guest: stay?.guestName ?? 'Guest', unit: stay?.unitName ?? '' })
    }
    return map
  }, [data.cases, data.stays])

  const branches = useMemo(
    () =>
      buildCircuitBranches({
        cases: data.cases,
        live: agents.live,
        actions: agents.actions,
        labels,
        stays: data.stays,
        people: data.people,
      }),
    [data.cases, agents.live, agents.actions, labels, data.stays, data.people],
  )

  return (
    <AgentControlView
      now={data.now}
      branches={branches}
      live={agents.live}
      switches={agents.switches}
      catalog={agents.catalog}
      tools={agents.tools}
      busy={busy}
      error={error ?? (agents.catalogError ? `The agent's tools could not be loaded: ${agents.catalogError}` : null)}
      renderCaseThread={(branch) => <LiveBranchThread key={branch.id} branch={branch} />}
      onSwitch={(agent, on) => void run({ type: 'agent.switched', agent, on })}
      onStopAll={() => void run({ type: 'agent.stoppedAll' })}
      onTool={(tool, mode, maxPerStay) => void run({ type: 'tool.set', tool, mode, maxPerStay })}
      onPause={(caseId) => void run({ type: 'agent.paused', caseId })}
      onResume={(caseId) => void run({ type: 'agent.resumed', caseId })}
      onTakeOver={(caseId) => void run({ type: 'staff.tookOver', caseId })}
      onApprove={(actionId) => void run({ type: 'action.approved', actionId })}
      onTell={(caseId, text) => void run({ type: 'agent.told', caseId, text })}
    />
  )
}

function LiveBranchThread({ branch }: { branch: CircuitBranch }) {
  const thread = useCaseThread(branch.c)
  const items = useMemo(() => sessionItems(branch.id, thread.messages, thread.events), [branch.id, thread.messages, thread.events])
  return <CircuitCaseTimeline items={items} loading={thread.loading} />
}
