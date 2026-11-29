// Agents (Obsidian Macro 3D Circuit Overview) on its own:
// verifies Switches popover (agent toggles by keyboard, tool settings, Stop all),
// branch selection -> Case Inspector (Approve, Pause, Take over, Steer),
// and central Helios Orb -> Ask Arbio supervisor chat.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ALL_ON, type ToolMode } from '../../../../domain/agents'
import { ThemeProvider } from '../../../ui'
import { AgentControlView, type AgentControlViewProps } from '../AgentControlView'
import { buildCircuitBranches } from '../logic/agentCircuit'
import { liveCases, type HeldRow } from '../logic/agents'
import { aCase, NOW } from '../logic/__tests__/rows'

const ANNAS = aCase({ id: 'C-2040', title: 'Neighbours loud' })
const DANIELS = aCase({ id: 'C-2041', title: 'Cannot get in', reservation_resource_id: 'rsv-3eeb36b503f1' })
const ELENAS = aCase({ id: 'C-2042', title: 'Smart lock jammed', status: 'needs_you', handover_note: 'Deadbolt clutch stalled' })
const HELD: HeldRow = {
  id: '7a1c6b9e-1f5e-4c2b-9f0a-3d7e2b8c4a10',
  case_id: 'C-2040',
  tool: 'reply',
  args: { text: 'We are on it.' },
  why: 'reply asks a person first',
  wake: {},
  status: 'held',
  created_at: '2026-11-28T17:30:00+01:00',
  decided_at: null,
  decided_by_id: null,
}

type Sent = Record<string, unknown>

function renderControl(sent: Sent[]) {
  const cases = [ANNAS, DANIELS, ELENAS]
  const live = liveCases(cases, [HELD], [], [], ALL_ON.switches)
  const labels = new Map([
    ['C-2040', { guest: 'Anna Weber', unit: 'Lindenhof Loft 31' }],
    ['C-2041', { guest: 'Daniel Okafor', unit: 'Lindenhof Studio 11' }],
    ['C-2042', { guest: 'Elena Vasquez', unit: 'Kreuzberg Terrace 4B' }],
  ])
  const branches = buildCircuitBranches({ cases, live, actions: [], labels })
  const props: AgentControlViewProps = {
    now: NOW,
    branches,
    live,
    switches: ALL_ON.switches,
    catalog: [
      { name: 'reply', description: 'Write to the guest.', mayAsk: true, alwaysOn: true },
      { name: 'unlockDoor', description: 'Open a door remotely. More.', mayAsk: true, alwaysOn: false },
      { name: 'webLookup', description: 'Look something up.', mayAsk: false, alwaysOn: false },
    ],
    tools: [],
    busy: false,
    error: null,
    onSwitch: (agent, on) => sent.push({ type: 'agent.switched', agent, on }),
    onStopAll: () => sent.push({ type: 'agent.stoppedAll' }),
    onTool: (tool: string, mode: ToolMode, maxPerStay: number | null) => sent.push({ type: 'tool.set', tool, mode, maxPerStay }),
    onPause: (caseId) => sent.push({ type: 'agent.paused', caseId }),
    onResume: (caseId) => sent.push({ type: 'agent.resumed', caseId }),
    onTakeOver: (caseId) => sent.push({ type: 'staff.tookOver', caseId }),
    onApprove: (actionId) => sent.push({ type: 'action.approved', actionId }),
    onTell: (caseId, text) => sent.push({ type: 'agent.told', caseId, text }),
  }
  return render(
    <ThemeProvider storage={null}>
      <MemoryRouter>
        <AgentControlView {...props} />
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('Agents', () => {
  it('Lena opens Switches and turns the voice agent off by keyboard', async () => {
    const user = userEvent.setup()
    const sent: Sent[] = []
    renderControl(sent)
    await user.click(screen.getByRole('button', { name: 'Switches' }))
    const voice = screen.getByRole('switch', { name: 'Voice agent' })
    expect(voice).toHaveAttribute('aria-checked', 'true')
    voice.focus()
    await user.keyboard(' ')
    expect(sent).toEqual([{ type: 'agent.switched', agent: 'voice', on: false }])
  })

  it('clicking a held branch opens the Case Inspector to approve; clicking another pauses or steers it', async () => {
    const user = userEvent.setup()
    const sent: Sent[] = []
    renderControl(sent)

    // Open Anna's branch (held for approval) from the accessible branches list
    const list = screen.getByRole('list', { name: 'Live cases' })
    await user.click(within(list).getByRole('button', { name: /Anna Weber/ }))
    await user.click(screen.getByRole('button', { name: 'Approve reply for Anna Weber' }))

    // Switch to Daniel's branch -> pause + steer
    await user.click(within(list).getByRole('button', { name: /Daniel Okafor/ }))
    await user.click(screen.getByRole('button', { name: 'Pause the agent for Daniel Okafor' }))
    await user.type(screen.getByLabelText('Steer this agent'), 'Offer late checkout{Enter}')

    expect(sent).toEqual([
      { type: 'action.approved', actionId: HELD.id },
      { type: 'agent.paused', caseId: 'C-2041' },
      { type: 'agent.told', caseId: 'C-2041', text: 'Offer late checkout' },
    ])
  })

  it('Stop all inside Switches asks first, then hands every case to people', async () => {
    const user = userEvent.setup()
    const sent: Sent[] = []
    renderControl(sent)
    await user.click(screen.getByRole('button', { name: 'Switches' }))
    await user.click(screen.getByRole('button', { name: 'Stop all · hand to people' }))
    expect(sent).toEqual([])
    const confirm = screen.getByRole('group', { name: 'Confirm Stop all' })
    expect(confirm).toHaveTextContent('Hand all 3 live cases to people?')
    await user.click(within(confirm).getByRole('button', { name: 'Yes, stop all' }))
    expect(sent).toEqual([{ type: 'agent.stoppedAll' }])
  })

  it('a tool is set to ask first and given a limit; reply keeps no Off or limit', async () => {
    const user = userEvent.setup()
    const sent: Sent[] = []
    renderControl(sent)
    await user.click(screen.getByRole('button', { name: 'Switches' }))
    await user.click(within(screen.getByRole('radiogroup', { name: 'reply may' })).getByRole('radio', { name: 'Ask' }))
    await user.type(screen.getByLabelText('unlockDoor max per stay'), '2{Enter}')
    expect(within(screen.getByRole('radiogroup', { name: 'webLookup may' })).queryByRole('radio', { name: 'Ask' })).not.toBeInTheDocument()
    expect({
      off: within(screen.getByRole('radiogroup', { name: 'reply may' })).queryByRole('radio', { name: 'Off' }),
      limit: screen.queryByLabelText('reply max per stay'),
    }).toEqual({ off: null, limit: null })
    expect(sent).toEqual([
      { type: 'tool.set', tool: 'reply', mode: 'ask', maxPerStay: null },
      { type: 'tool.set', tool: 'unlockDoor', mode: 'on', maxPerStay: 2 },
    ])
  })

  it('tapping the central Helios Orb opens Ask Arbio and highlights stuck branches with jump links', async () => {
    const user = userEvent.setup()
    const sent: Sent[] = []
    renderControl(sent)
    await user.click(screen.getByRole('button', { name: 'Ask Arbio about any active agent' }))
    await user.click(screen.getByRole('button', { name: 'Which agents are stuck right now?' }))
    const jump = await screen.findByRole('button', { name: /Elena Vasquez/ })
    await user.click(jump)
    await user.click(screen.getByRole('button', { name: 'Stop and take over Elena Vasquez' }))
    expect(sent).toEqual([{ type: 'staff.tookOver', caseId: 'C-2042' }])
  })
})
