import { useMemo, type ReactNode } from 'react'
import { ACTION_EVENTS } from '../../../domain/agents'
import { useLive, useLiveQuery } from '../../live'
import { supabase } from '../../session'
import { AgentsContext, type AgentsData } from './agentData'
import { loadAgentTools } from './agentsApi'
import { useAdmin } from './data'
import { liveCases, switchesOf, type ActionEventRow, type HeldRow } from './logic/agents'

/** How many of the agent's newest actions the screens keep: the log, Doing now and the limits read them. */
const ACTIONS = 400

const ACTION_KINDS = [ACTION_EVENTS.called, ACTION_EVENTS.refused, ACTION_EVENTS.suggested, ACTION_EVENTS.heldBack, ACTION_EVENTS.undone]

async function loadActions(): Promise<ActionEventRow[]> {
  const { data, error } = await supabase
    .from('events')
    .select('id, case_id, kind, summary, data, occurred_at')
    .in('kind', ACTION_KINDS)
    .order('occurred_at', { ascending: false })
    .limit(ACTIONS)
  if (error) throw new Error(error.message)
  return data
}

/** Agent control's data for every admin screen (the nav card, Agents, one case): kept live. Inside AdminDataProvider. */
export function AgentDataProvider({ children }: { children: ReactNode }) {
  const admin = useAdmin()
  const switches = useLive('agent_switches')
  const tools = useLive('agent_tools')
  const held = useLive('agent_held_actions', { order: { column: 'created_at' } })
  const actions = useLiveQuery('agent-actions', loadActions, [{ table: 'events' }])
  const catalog = useLiveQuery('agent-tools', loadAgentTools, [])

  const value = useMemo<AgentsData>(() => {
    const on = switchesOf(switches.rows)
    const heldRows = held.rows as HeldRow[]
    const actionRows = actions.value ?? []
    return {
      switches: on,
      tools: tools.rows,
      catalog: catalog.value ?? [],
      catalogError: catalog.error,
      held: heldRows,
      actions: actionRows,
      live: liveCases(admin.cases, heldRows, admin.messages, actionRows, on),
    }
  }, [switches.rows, tools.rows, held.rows, actions.value, catalog.value, catalog.error, admin.cases, admin.messages])

  return <AgentsContext.Provider value={value}>{children}</AgentsContext.Provider>
}
