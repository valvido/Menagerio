// The agent's tools for Agent control (GET /api/agents/tools). Only the list:
// their settings are rows admins read live (agent_tools), and every change is
// an event (tool.set), sent with api.send.
import type { AgentToolInfo } from '../../../domain/agents'
import { supabase } from '../../session'

export async function loadAgentTools(): Promise<AgentToolInfo[]> {
  const token = (await supabase.auth.getSession()).data.session?.access_token
  if (!token) throw new Error('signed out')
  const res = await fetch('/api/agents/tools', { headers: { authorization: `Bearer ${token}` } })
  if (!res.ok) throw new Error(`the server answered ${res.status}`)
  return ((await res.json()) as { tools: AgentToolInfo[] }).tools
}
