import { useMemo } from 'react'
import { useNavigate } from 'react-router'
import { ACTION_EVENTS, actionLog, type ActionEvent, type HeldAction } from '../../../domain/agents'
import { AgentControlView, type CaseLabel } from './AgentControlView'
import { useAgents } from './agentData'
import { useAdmin } from './data'
import { useRun } from './useRun'

const HOUR = 3_600_000

/** Agents (design/screens/Agent-Control): the view on Agent control's live data; every control is an event. */
export function AgentControlScreen() {
  const data = useAdmin()
  const agents = useAgents()
  const navigate = useNavigate()
  const { busy, error, run } = useRun()

  const labels = useMemo(() => {
    const map = new Map<string, CaseLabel>()
    for (const c of data.cases) {
      const stay = c.reservation_resource_id ? data.stays.get(c.reservation_resource_id) : undefined
      map.set(c.id, { guest: stay?.guestName ?? 'Guest', unit: stay?.unitName ?? '' })
    }
    return map
  }, [data.cases, data.stays])
  const log = useMemo(() => actionLog(agents.actions as ActionEvent[], agents.held as HeldAction[]), [agents.actions, agents.held])
  const since = data.now.getTime() - HOUR
  const lastHour = agents.actions.filter((a) => new Date(a.occurred_at).getTime() >= since)

  return (
    <AgentControlView
      now={data.now}
      live={agents.live}
      labels={labels}
      switches={agents.switches}
      catalog={agents.catalog}
      tools={agents.tools}
      log={log}
      actionsLastHour={{ done: lastHour.filter((a) => a.kind === ACTION_EVENTS.called).length, undone: lastHour.filter((a) => a.kind === ACTION_EVENTS.undone).length }}
      busy={busy}
      error={error ?? (agents.catalogError ? `The agent's tools could not be loaded: ${agents.catalogError}` : null)}
      onSwitch={(agent, on) => void run({ type: 'agent.switched', agent, on })}
      onStopAll={() => void run({ type: 'agent.stoppedAll' })}
      onTool={(tool, mode, maxPerStay) => void run({ type: 'tool.set', tool, mode, maxPerStay })}
      onPause={(caseId) => void run({ type: 'agent.paused', caseId })}
      onResume={(caseId) => void run({ type: 'agent.resumed', caseId })}
      onTakeOver={async (caseId) => {
        if (await run({ type: 'staff.tookOver', caseId })) navigate(`/admin/cases/${caseId}`)
      }}
      onApprove={(actionId) => void run({ type: 'action.approved', actionId })}
    />
  )
}
