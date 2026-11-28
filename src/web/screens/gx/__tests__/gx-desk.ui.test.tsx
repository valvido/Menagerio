// The Guest Experience desk on its own (it takes its rows and a way to decide,
// and reaches no module): Priya picks an option by keyboard and sends it with
// her message; a colleague above their limits sees why and cannot send.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '../../../ui'
import { GxDeskView, type DeskRequest, type GxDeskProps } from '../GxDeskView'

const OWEN: DeskRequest = {
  id: '6a1c2b8e-0000-4000-8000-000000000001',
  caseId: 'C-2050',
  status: 'waiting',
  reason: 'promise_not_kept',
  asks: 'Asks 40% back',
  askedPercent: 40,
  askedEur: null,
  problem: 'No heat',
  coreFunction: true,
  nightsAffected: 1,
  fixedAt: '2026-11-12T10:00:00Z',
  ourMiss: 'No follow-up',
  createdAt: '2026-11-28T08:12:00Z',
  decidedAt: null,
  decidedKind: null,
  decidedAmount: null,
  guest: 'Owen Garrity',
  flat: 'Lindenhof Loft 31',
  channel: 'airbnbOfficial',
  arrival: '2026-11-10',
  departure: '2026-11-14',
  paid: 585.3,
  nightlyRate: 121,
}

function Desk(props: Partial<GxDeskProps>) {
  return (
    <ThemeProvider storage={null}>
      <MemoryRouter>
        <GxDeskView
          tab="compensation"
          desk="guest_experience"
          requests={[OWEN]}
          refunds={[]}
          selectedId={undefined}
          now={new Date('2026-11-30T10:00:00+01:00')}
          today="2026-11-30"
          basePath="/admin/compensation"
          loading={false}
          onDecide={async () => ({ ok: true })}
          {...props}
        />
      </MemoryRouter>
    </ThemeProvider>
  )
}

describe('the Guest Experience desk', () => {
  it('Priya picks the 40% Owen asks by keyboard and sends it to FinOps with her message', async () => {
    const user = userEvent.setup()
    const onDecide = vi.fn(async () => ({ ok: true as const }))
    render(<Desk onDecide={onDecide} />)
    expect(screen.getByRole('heading', { name: 'Owen Garrity: Asks 40% back' })).toBeTruthy()

    const options = screen.getAllByRole('radio')
    expect(options).toHaveLength(3)
    options[0].focus()
    await user.keyboard('{ArrowDown}')
    expect((options[1] as HTMLInputElement).checked).toBe(true)

    const message = screen.getByRole('textbox', { name: 'Message to the guest' })
    await user.clear(message)
    await user.type(message, 'Hi Owen, we refund 40% of your stay.')
    await user.click(screen.getByRole('button', { name: 'Approve and send to FinOps' }))
    expect(onDecide).toHaveBeenCalledWith(OWEN.id, 'asked', 'Hi Owen, we refund 40% of your stay.')
  })

  it('on a weekday Guest Communication sees why it is not theirs, and cannot send', () => {
    render(<Desk desk="guest_communication" />)
    expect(screen.getByRole('alert').textContent).toMatch(/Guest Experience decides/)
    expect((screen.getByRole('button', { name: 'Approve and send to FinOps' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('a refusal from the server is shown', async () => {
    const user = userEvent.setup()
    render(<Desk onDecide={async () => ({ ok: false, reason: 'This one changed meanwhile.' })} />)
    await user.click(screen.getByRole('button', { name: 'Approve and send to FinOps' }))
    expect(screen.getByRole('alert').textContent).toBe('This one changed meanwhile.')
  })
})
