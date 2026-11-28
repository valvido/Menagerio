// Agents (Agent-Control) on its own (it takes props and reaches no module):
// do the switches, the held action's Approve, the tool settings and Stop all
// reach what the screen sends, by keyboard too.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ALL_ON, type ToolMode } from '../../../../domain/agents'
import { ThemeProvider } from '../../../ui'
import { AgentControlView, type AgentControlViewProps } from '../AgentControlView'
import { liveCases, type HeldRow } from '../logic/agents'
import { aCase, NOW } from '../logic/__tests__/rows'

const ANNAS = aCase({ id: 'C-2040', title: 'Neighbours loud' })
const DANIELS = aCase({ id: 'C-2041', title: 'Cannot get in', reservation_resource_id: 'rsv-3eeb36b503f1' })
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
  const props: AgentControlViewProps = {
    now: NOW,
    live: liveCases([ANNAS, DANIELS], [HELD], [], [], ALL_ON.switches),
    labels: new Map([
      ['C-2040', { guest: 'Anna Weber', unit: 'Lindenhof Loft 31' }],
      ['C-2041', { guest: 'Daniel Okafor', unit: 'Lindenhof Studio 11' }],
    ]),
    switches: ALL_ON.switches,
    catalog: [
      { name: 'reply', description: 'Write to the guest.', mayAsk: true, alwaysOn: true },
      { name: 'unlockDoor', description: 'Open a door remotely. More.', mayAsk: true, alwaysOn: false },
      { name: 'webLookup', description: 'Look something up.', mayAsk: false, alwaysOn: false },
    ],
    tools: [],
    log: [],
    actionsLastHour: { done: 0, undone: 0 },
    busy: false,
    error: null,
    onSwitch: (agent, on) => sent.push({ type: 'agent.switched', agent, on }),
    onStopAll: () => sent.push({ type: 'agent.stoppedAll' }),
    onTool: (tool: string, mode: ToolMode, maxPerStay: number | null) => sent.push({ type: 'tool.set', tool, mode, maxPerStay }),
    onPause: (caseId) => sent.push({ type: 'agent.paused', caseId }),
    onResume: (caseId) => sent.push({ type: 'agent.resumed', caseId }),
    onTakeOver: (caseId) => sent.push({ type: 'staff.tookOver', caseId }),
    onApprove: (actionId) => sent.push({ type: 'action.approved', actionId }),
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
  it('Lena switches the voice agent off with the keyboard', async () => {
    const user = userEvent.setup()
    const sent: Sent[] = []
    renderControl(sent)
    const voice = screen.getByRole('switch', { name: 'Voice agent' })
    expect(voice).toHaveAttribute('aria-checked', 'true')
    voice.focus()
    await user.keyboard(' ')
    expect(sent).toEqual([{ type: 'agent.switched', agent: 'voice', on: false }])
  })

  it('the case held for approval comes first and is approved from the table; the other is paused', async () => {
    const user = userEvent.setup()
    const sent: Sent[] = []
    renderControl(sent)
    const rows = within(screen.getByRole('list', { name: 'Live cases' })).getAllByRole('listitem')
    expect(within(rows[0]).getByText('Needs approval')).toBeInTheDocument()
    await user.click(within(rows[0]).getByRole('button', { name: 'Approve reply for Anna Weber' }))
    await user.click(screen.getByRole('button', { name: 'Pause the agent for Daniel Okafor' }))
    expect(sent).toEqual([
      { type: 'action.approved', actionId: HELD.id },
      { type: 'agent.paused', caseId: 'C-2041' },
    ])
  })

  it('Stop all asks first, then hands every case to people', async () => {
    const user = userEvent.setup()
    const sent: Sent[] = []
    renderControl(sent)
    await user.click(screen.getByRole('button', { name: 'Stop all · hand to people' }))
    expect(sent).toEqual([])
    const confirm = screen.getByRole('group', { name: 'Confirm Stop all' })
    expect(confirm).toHaveTextContent('Hand all 2 live cases to people?')
    await user.click(within(confirm).getByRole('button', { name: 'Yes, stop all' }))
    expect(sent).toEqual([{ type: 'agent.stoppedAll' }])
  })

  it('a tool is set to ask first and given a limit; one that cannot wait offers no Ask, and reply is never off or limited', async () => {
    const user = userEvent.setup()
    const sent: Sent[] = []
    renderControl(sent)
    await user.click(within(screen.getByRole('radiogroup', { name: 'reply may' })).getByRole('radio', { name: 'Ask' }))
    await user.type(screen.getByLabelText('unlockDoor max per stay'), '2{Enter}')
    expect(within(screen.getByRole('radiogroup', { name: 'webLookup may' })).queryByRole('radio', { name: 'Ask' })).not.toBeInTheDocument()
    // reply keeps guests answered: no Off and no limit.
    expect({
      off: within(screen.getByRole('radiogroup', { name: 'reply may' })).queryByRole('radio', { name: 'Off' }),
      limit: screen.queryByLabelText('reply max per stay'),
    }).toEqual({ off: null, limit: null })
    expect(sent).toEqual([
      { type: 'tool.set', tool: 'reply', mode: 'ask', maxPerStay: null },
      { type: 'tool.set', tool: 'unlockDoor', mode: 'on', maxPerStay: 2 },
    ])
  })
})
