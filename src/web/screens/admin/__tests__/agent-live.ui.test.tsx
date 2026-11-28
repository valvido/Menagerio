// The agent's live view on its own (it takes props and reaches no module): a
// colleague watching the agent finds each step in a log a screen reader
// follows, and can take over from it by keyboard.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ThemeProvider } from '../../../ui'
import { AgentLiveView } from '../AgentLiveView'
import { agentSteps } from '../logic/agentLive'
import { caseActions } from '../logic/caseActions'
import { caseTimeline } from '../logic/timeline'
import { aCase, aJob, aMessage, anEvent, AYLIN } from '../logic/__tests__/rows'

const CASE = aCase({ id: 'C-2050', title: 'Cannot get in', urgency: 'urgent' })
const STUCK = aMessage({ id: 'm1', case_id: 'C-2050', created_at: '2026-11-28T23:47:00+01:00', body: 'The door of the apartment does not open.' })
const EVENTS = [
  anEvent({ id: 1, case_id: 'C-2050', occurred_at: '2026-11-28T23:47:02+01:00', kind: 'rule_checked', summary: 'Remote unlock allowed: active booking, check-in window, 1st unlock this stay', data: { allowed: true } }),
  anEvent({ id: 2, case_id: 'C-2050', occurred_at: '2026-11-28T23:47:03+01:00', kind: 'door_unlock', summary: 'Opened the apartment door remotely', data: { door: 'apartment_door', result: 'opened', confirmedAt: '2026-11-28T23:47:03+01:00' } }),
]
const BATTERY = aJob({ id: 'J-5130', title: 'Change lock batteries (5%) · Lindenhof Studio 11' })

function Harness({ sent }: { sent: string[] }) {
  const [c, setC] = useState(CASE)
  const actions = caseActions(c, { personId: AYLIN, desk: 'guest_communication' })
  return (
    <AgentLiveView
      c={c}
      stay={undefined}
      holderName={null}
      actions={actions}
      steps={agentSteps({ caseId: c.id, messages: [STUCK], events: EVENTS, stay: undefined, jobs: [BATTERY], teamName: () => 'Property Management Berlin' })}
      conversation={caseTimeline([STUCK], [])}
      busy={false}
      error={null}
      tabs={null}
      onTakeOver={() => {
        sent.push('staff.tookOver')
        setC({ ...c, taken_over_by_id: AYLIN })
      }}
    />
  )
}

const renderView = (sent: string[] = []) =>
  render(
    <MemoryRouter>
      <ThemeProvider storage={null}>
        <Harness sent={sent} />
      </ThemeProvider>
    </MemoryRouter>,
  )

describe('the agent live view', () => {
  it('lists every step in a log a screen reader follows, ending with the lock confirmation and the batteries job', () => {
    renderView()
    const log = screen.getByRole('log', { name: 'What the agent does' })
    const steps = within(log).getAllByRole('listitem').map((li) => li.textContent)
    expect(steps.at(-2)).toMatch(/Unlocked · confirmed by lock 23:47:03/)
    expect(steps.at(-1)).toMatch(/Follow-up.*Change lock batteries/)
    expect(screen.getByRole('region', { name: 'Conversation with the guest' })).toHaveTextContent('The door of the apartment does not open.')
  })

  it('takes over from the agent by keyboard', async () => {
    const sent: string[] = []
    renderView(sent)
    const user = userEvent.setup()
    await user.tab()
    expect(screen.getByRole('button', { name: 'Take over' })).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(sent).toEqual(['staff.tookOver'])
    expect({ takeOver: screen.queryByRole('button', { name: 'Take over' }), holder: screen.getByText('You are handling').tagName }).toEqual({ takeOver: null, holder: 'SPAN' })
  })

  it('links Playbook Brain citations straight into the Brain view', () => {
    const cited = anEvent({
      id: 9,
      case_id: 'C-2050',
      occurred_at: '2026-11-28T23:47:01+01:00',
      kind: 'knowledge_used',
      summary: 'Checked Playbook Brain (Heating): WG: Wartungsarbeiten Heizung Vorderhaus',
      data: {
        topic: 'Heating',
        sources: [{ id: 'email:e-42', title: 'WG: Wartungsarbeiten Heizung Vorderhaus', kind: 'Notice' }],
      },
    })
    render(
      <MemoryRouter>
        <ThemeProvider storage={null}>
          <AgentLiveView
            c={CASE}
            stay={undefined}
            holderName={null}
            actions={caseActions(CASE, { personId: AYLIN, desk: 'guest_communication' })}
            steps={agentSteps({ caseId: CASE.id, messages: [STUCK], events: [cited], stay: undefined, jobs: [], teamName: () => 'PM' })}
            conversation={caseTimeline([STUCK], [])}
            busy={false}
            error={null}
            tabs={null}
            onTakeOver={() => {}}
          />
        </ThemeProvider>
      </MemoryRouter>,
    )
    const link = screen.getByRole('link', { name: 'WG: Wartungsarbeiten Heizung Vorderhaus' })
    expect(link).toHaveAttribute('href', '/admin/playbook?view=brain&node=email%3Ae-42')
  })
})
