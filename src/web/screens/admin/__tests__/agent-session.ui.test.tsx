// Watching one case (Agent-Session) on its own (it takes props and reaches no
// module): editing and approving what the agent holds, telling it what to do
// instead, and Undo only when something can be undone.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Undoable } from '../../../../domain/agents'
import { ThemeProvider } from '../../../ui'
import { AgentSessionView, type AgentSessionViewProps } from '../AgentSessionView'
import type { HeldRow } from '../logic/agents'
import { aCase, NOW } from '../logic/__tests__/rows'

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

function renderSession(sent: Sent[], over: Partial<AgentSessionViewProps> = {}) {
  const props: AgentSessionViewProps = {
    c: aCase({ id: 'C-2040', title: 'Neighbours loud' }),
    guest: 'Anna Weber',
    unit: 'Lindenhof Loft 31',
    channel: 'chat',
    now: NOW,
    holder: 'agent',
    off: null,
    items: [],
    held: [HELD],
    undoable: null,
    why: [],
    limits: [],
    sent: { messages: 0, jobs: [] },
    busy: false,
    error: null,
    onPause: () => sent.push({ type: 'agent.paused' }),
    onResume: () => sent.push({ type: 'agent.resumed' }),
    onUndo: () => sent.push({ type: 'action.undone' }),
    onTakeOver: () => sent.push({ type: 'staff.tookOver' }),
    onApprove: (actionId, args) => sent.push({ type: 'action.approved', actionId, ...(args ? { args } : {}) }),
    onTell: (text, insteadOf) => sent.push({ type: 'agent.told', text, ...(insteadOf ? { insteadOf } : {}) }),
    onLevel: (level) => sent.push({ type: 'agent.levelSet', level }),
    ...over,
  }
  return render(
    <ThemeProvider storage={null}>
      <MemoryRouter>
        <AgentSessionView {...props} />
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('watching a case', () => {
  it('Lena edits the held message and approves her version', async () => {
    const user = userEvent.setup()
    const sent: Sent[] = []
    renderSession(sent)
    expect(screen.getByLabelText('Held for you: reply')).toHaveTextContent('Held because reply asks a person first.')
    await user.click(screen.getByRole('button', { name: 'Edit message' }))
    const message = screen.getByLabelText('Message')
    await user.clear(message)
    await user.type(message, 'Sorry, Anna. I am asking the building to keep it down.')
    await user.click(screen.getByRole('button', { name: 'Approve with changes' }))
    expect(sent).toEqual([{ type: 'action.approved', actionId: HELD.id, args: { text: 'Sorry, Anna. I am asking the building to keep it down.' } }])
  })

  it('she tells the agent to do something else instead, by keyboard', async () => {
    const user = userEvent.setup()
    const sent: Sent[] = []
    renderSession(sent)
    await user.click(screen.getByRole('button', { name: 'Do something else' }))
    expect(screen.getByLabelText('Tell the agent')).toHaveFocus()
    await user.keyboard('Offer earplugs from the welcome box.{Enter}')
    expect(sent).toEqual([{ type: 'agent.told', text: 'Offer earplugs from the welcome box.', insteadOf: HELD.id }])
  })

  it('Undo is offered only when something can be undone, and says what it reverses', async () => {
    const user = userEvent.setup()
    const sent: Sent[] = []
    const { unmount } = renderSession(sent)
    expect(screen.queryByRole('button', { name: /Undo/ })).not.toBeInTheDocument()
    unmount()

    const undoable: Undoable = { eventId: '12', jobId: 'J-5121', summary: 'openJob: Heating technician' }
    renderSession(sent, { undoable })
    await user.click(screen.getByRole('button', { name: 'Undo last action: openJob: Heating technician' }))
    expect(sent).toEqual([{ type: 'action.undone' }])
  })
})
