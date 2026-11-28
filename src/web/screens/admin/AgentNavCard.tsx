// The agent overview at the top of the admin sidebar (design/screens/Nav-Admin):
// the orb, how many cases the agent works on and how many need you, and the
// switch for all agents. Takes props and reaches no module.
import { Card, Orb, Switch, Text, TextLink } from '../../ui'

export type AgentNavCardProps = {
  on: boolean
  live: number
  needsYou: number
  busy: boolean
  /** Why the last switch did not go through. */
  error: string | null
  onSwitch(on: boolean): void
}

export function AgentNavCard({ on, live, needsYou, busy, error, onSwitch }: AgentNavCardProps) {
  return (
    <Card className="agt-nav-card">
      <Orb state={on ? 'listen' : 'idle'} size={32} />
      <span className="adm-stack-2" style={{ flex: 1, minWidth: 0 }}>
        <TextLink to="/admin/agents" className="agt-nav-link">
          Agents
        </TextLink>
        <Text size="xs" tone="muted">
          {on ? `${live} live · ${needsYou} needs you` : 'All paused'}
        </Text>
        {error && (
          <Text size="xs" role="alert" className="ui-error">
            {error}
          </Text>
        )}
      </span>
      <Switch label="All agents" on={on} disabled={busy} onChange={onSwitch} />
    </Card>
  )
}
