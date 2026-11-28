// Agent control's data, shared by the nav card and the agent screens.
// AgentDataProvider.tsx loads it.
import { createContext, useContext } from 'react'
import type { AgentSwitch, AgentToolInfo } from '../../../domain/agents'
import type { ActionEventRow, HeldRow, LiveCase, ToolRow } from './logic/agents'

export type AgentsData = {
  switches: Record<AgentSwitch, boolean>
  /** Tool settings; a tool without a row is on, with no limit. */
  tools: ToolRow[]
  /** The agent's tools, from the server. */
  catalog: AgentToolInfo[]
  catalogError: string | null
  /** Every held action, oldest first. */
  held: HeldRow[]
  /** The agent's newest actions on the timeline, newest first. */
  actions: ActionEventRow[]
  /** The cases the agent works on now. */
  live: LiveCase[]
}

export const AgentsContext = createContext<AgentsData | null>(null)

export function useAgents(): AgentsData {
  const data = useContext(AgentsContext)
  if (!data) throw new Error('useAgents needs an <AgentDataProvider> above it')
  return data
}
