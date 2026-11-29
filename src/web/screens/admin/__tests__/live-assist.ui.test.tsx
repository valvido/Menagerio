// Live assist's view on its own (it takes props and reaches no module): can a
// colleague answer a ringing call, use what the copilot offers and end the
// call, by keyboard too.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ThemeProvider } from '../../../ui'
import type { Assist } from '../callsApi'
import { LiveAssistView, type LiveAssistViewProps } from '../LiveAssistView'
import { transcript, type CallRow } from '../logic/calls'

const RINGING: CallRow = {
  id: 'call-1',
  case_id: 'C-7',
  reservation_resource_id: 'rsv-3eeb36b503f1',
  status: 'ringing',
  colleague_id: null,
  guest_language: 'pl',
  rang_at: '2026-11-28T13:05:00Z',
  answered_at: null,
  ended_at: null,
  summary: null,
}
const ASSIST: Assist = {
  sayNext: { draftId: '41', text: 'Yes, the technician comes at 16:00 today.' },
  playbook: { source: 'rule', title: 'No heating or hot water in the unit', steps: [{ n: 1, text: 'Ask who is staying.' }, { n: 2, text: 'Point to the spare heater.' }], current: 2 },
  proposals: [
    {
      id: '900',
      title: 'Bring a second electric heater',
      team: 'property_management_de',
      urgency: 'high',
      scope: 'reservation',
      job: { kind: 'bring_item', title: 'Bring a second electric heater', target: { scope: 'reservation', reservationId: 'rsv-3eeb36b503f1' }, handedToId: 'pm', urgency: 'high' },
      caseIds: ['C-7'],
      opened: false,
    },
  ],
  lookedUp: [{ label: 'Heating', value: 'Vaillant ecoTEC, installed 2009' }],
  tags: ['Heating failure', 'Frustrated'],
}

type Done = { what: string; value?: unknown }

/** The view with the call state an answer brings, recording what the colleague does. */
function Harness({ done, direct = false }: { done: Done[]; direct?: boolean }) {
  const [call, setCall] = useState(RINGING)
  const [mode, setMode] = useState<'direct' | 'relayed'>(direct ? 'direct' : 'relayed')
  const [muted, setMuted] = useState(false)
  const mine = call.status === 'live'
  const props: LiveAssistViewProps = {
    call,
    guest: { name: 'Anna Zielińska', unitName: 'Lindenhof Loft 31', bookingCode: '5147351108' },
    mine,
    holderName: null,
    lines: transcript([{ id: 'l1', call_id: 'call-1', speaker: 'guest', said: 'Jest zimno.', english: 'It is cold.', for_guest: null, at: '2026-11-28T13:05:00Z' }], 'Anna'),
    heard: '',
    length: '0:12',
    assist: mine ? ASSIST : null,
    sayNext: mine ? ASSIST.sayNext!.text : null,
    mic: 'unavailable',
    busy: false,
    error: null,
    onAnswer: () => {
      done.push({ what: 'answer' })
      setCall({ ...call, status: 'live', colleague_id: 'marek', answered_at: '2026-11-28T13:06:00Z' })
    },
    onSay: (text) => done.push({ what: 'say', value: text }),
    onSayNext: () => done.push({ what: 'sayNext' }),
    onShorter: () => done.push({ what: 'shorter' }),
    onOpenJob: (id) => done.push({ what: 'openJob', value: id }),
    onEnd: (handBack) => done.push({ what: 'end', value: handBack }),
    onMic: () => done.push({ what: 'mic' }),
    line: mine
      ? {
          mode,
          state: 'connected',
          muted,
          level: () => 0,
          canDirect: true,
          onSwitch: (next) => {
            done.push({ what: 'mode', value: next })
            setMode(next)
          },
          onMute: () => setMuted((m) => !m),
        }
      : null,
  }
  return <LiveAssistView {...props} />
}

const renderAssist = (done: Done[], direct = false) =>
  render(
    <ThemeProvider storage={null}>
      <MemoryRouter>
        <Harness done={done} direct={direct} />
      </MemoryRouter>
    </ThemeProvider>,
  )

describe('Live assist', () => {
  it('Marek answers a ringing call by keyboard and sees what the copilot offers', async () => {
    const user = userEvent.setup()
    const done: Done[] = []
    renderAssist(done)
    expect(screen.getByText('Anna is calling and asked for a person')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Say next' })).not.toBeInTheDocument()

    screen.getByRole('button', { name: 'Answer' }).focus()
    await user.keyboard('{Enter}')

    expect(done).toEqual([{ what: 'answer' }])
    expect(screen.getByRole('list', { name: 'Transcript' })).toHaveTextContent('It is cold.')
    expect(screen.getByRole('region', { name: 'Say next' })).toHaveTextContent('the technician comes at 16:00')
    const playbook = screen.getByRole('region', { name: 'From the playbook' })
    expect(within(playbook).getByText('Point to the spare heater.').closest('li')).toHaveAttribute('aria-current', 'step')
    expect(within(screen.getByRole('list', { name: 'Tags' })).getAllByRole('listitem').map((t) => t.textContent)).toEqual(['Heating failure', 'Frustrated'])
  })

  it('on the call, the suggestion is said, the proposed job handed over, a typed line said, and the call ended', async () => {
    const user = userEvent.setup()
    const done: Done[] = []
    renderAssist(done)
    await user.click(screen.getByRole('button', { name: 'Answer' }))

    await user.click(within(screen.getByRole('region', { name: 'Say next' })).getByRole('button', { name: 'Copy to chat' }))
    await user.click(within(screen.getByRole('listitem', { name: 'Bring a second electric heater' })).getByRole('button', { name: 'Hand over' }))
    await user.type(screen.getByLabelText('What you say'), 'I stay on the line.{Enter}')
    await user.click(screen.getByRole('button', { name: 'End call' }))

    expect(done).toEqual([
      { what: 'answer' },
      { what: 'sayNext' },
      { what: 'openJob', value: '900' },
      { what: 'say', value: 'I stay on the line.' },
      { what: 'end', value: true },
    ])
    expect(screen.getByLabelText('What you say')).toHaveValue('')
  })

  it('ending the call can keep the case with the colleague', async () => {
    const user = userEvent.setup()
    const done: Done[] = []
    renderAssist(done)
    await user.click(screen.getByRole('button', { name: 'Answer' }))
    await user.click(screen.getByRole('button', { name: 'End, keep the case' }))
    expect(done.at(-1)).toEqual({ what: 'end', value: false })
  })

  it('voice to voice, nothing is read out for Marek: he reads the suggestion himself, and can switch to translated', async () => {
    const user = userEvent.setup()
    const done: Done[] = []
    renderAssist(done, true)
    await user.click(screen.getByRole('button', { name: 'Answer' }))

    const how = screen.getByRole('region', { name: 'How the guest hears you' })
    expect(how).toHaveTextContent('Voice to voice · Connected')
    expect(within(screen.getByRole('region', { name: 'Say next' })).queryByRole('button', { name: 'Copy to chat' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('What you say')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Mute' }))
    expect(screen.getByRole('button', { name: 'Unmute' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(within(how).getByRole('button', { name: 'Translate for me' }))
    expect(done.at(-1)).toEqual({ what: 'mode', value: 'relayed' })
    expect(how).toHaveTextContent('Translated · Polish')
    expect(screen.getByLabelText('What you say')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Say next' })).getByRole('button', { name: 'Copy to chat' })).toBeInTheDocument()
  })
})
