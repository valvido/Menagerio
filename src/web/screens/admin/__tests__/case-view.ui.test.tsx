// The case view on its own (it takes props and reaches no module): can a
// colleague take over, edit and send the agent's draft, by keyboard too, and
// does the screen stay read only while someone else talks to the guest.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { ThemeProvider } from '../../../ui'
import { CaseView, type CaseViewProps } from '../CaseView'
import { caseActions } from '../logic/caseActions'
import { caseTimeline } from '../logic/timeline'
import { aCase, aMessage, AYLIN, LENA } from '../logic/__tests__/rows'

const NEEDS_YOU = aCase({ id: 'C-2040', title: 'Heating off, baby on site', status: 'needs_you', needs_you_reason: 'guest_asked', handover_note: 'Reset failed twice.' })
const GUEST = aMessage({ id: 'm1', created_at: '2026-11-28T17:00:00+01:00', body: 'Please can a real person help?' })
const DRAFT = aMessage({
  id: '7a1c6b9e-1f5e-4c2b-9f0a-3d7e2b8c4a10',
  created_at: '2026-11-28T17:05:00+01:00',
  author_kind: 'agent',
  visibility: 'internal',
  draft_status: 'open',
  body: 'Hi, a technician comes at 19:15.',
})
const ME = { personId: AYLIN, desk: 'guest_communication' as const }

type Sent = { type: string; text?: string }

/** The view with the case state a takeover would bring, recording what the colleague sends. */
function Harness({ initial, sent }: { initial: typeof NEEDS_YOU; sent: Sent[] }) {
  const [c, setC] = useState(initial)
  const props: CaseViewProps = {
    c,
    stay: undefined,
    holderName: c.taken_over_by_id === LENA ? 'Lena Hartmann' : null,
    myName: 'Aylin Demir',
    actions: caseActions(c, ME),
    timeline: caseTimeline([GUEST, DRAFT], []),
    draft: DRAFT,
    busy: false,
    error: null,
    onTakeOver: () => {
      sent.push({ type: 'staff.tookOver' })
      setC({ ...c, status: 'in_progress', needs_you_reason: null, taken_over_by_id: AYLIN, taken_over_at: '2026-11-28T17:10:00+01:00' })
    },
    onHandBack: () => sent.push({ type: 'staff.handedBack' }),
    onSendDraft: (_, edited) => sent.push({ type: 'draft.sent', text: edited }),
    onDismissDraft: () => sent.push({ type: 'draft.dismissed' }),
    onReply: (text) => sent.push({ type: 'staff.said', text }),
  }
  return <CaseView {...props} />
}

const renderCase = (initial: typeof NEEDS_YOU, sent: Sent[] = []) =>
  render(
    <ThemeProvider storage={null}>
      <Harness initial={initial} sent={sent} />
    </ThemeProvider>,
  )

describe('a case', () => {
  it('Aylin takes over, edits the agent draft and sends her version', async () => {
    const user = userEvent.setup()
    const sent: Sent[] = []
    renderCase(NEEDS_YOU, sent)
    expect(screen.queryByLabelText('Agent draft')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Take over' }))
    expect(screen.getByRole('status')).toHaveTextContent('You are talking to the guest')

    const draft = screen.getByLabelText('Agent draft')
    await user.clear(draft)
    await user.type(draft, 'Hi Anna, Aylin here. The technician comes at 19:15.')
    await user.click(screen.getByRole('button', { name: 'Send as Aylin' }))

    expect(sent).toEqual([{ type: 'staff.tookOver' }, { type: 'draft.sent', text: 'Hi Anna, Aylin here. The technician comes at 19:15.' }])
  })

  it('a draft sent unchanged goes out as the agent wrote it, and it can be done by keyboard', async () => {
    const user = userEvent.setup()
    const sent: Sent[] = []
    renderCase(NEEDS_YOU, sent)

    screen.getByRole('button', { name: 'Take over' }).focus()
    await user.keyboard('{Enter}')
    await user.click(screen.getByLabelText('Agent draft'))
    await user.tab() // Dismiss draft
    await user.tab() // Send
    expect(screen.getByRole('button', { name: 'Send as Aylin' })).toHaveFocus()
    await user.keyboard('{Enter}')

    expect(sent).toEqual([{ type: 'staff.tookOver' }, { type: 'draft.sent', text: undefined }])
  })

  it('the agent draft shows as internal in the conversation, apart from what the guest sees', () => {
    renderCase({ ...NEEDS_YOU, status: 'in_progress', needs_you_reason: null, taken_over_by_id: AYLIN, taken_over_at: '2026-11-28T17:10:00+01:00' })
    const thread = screen.getByRole('list', { name: 'Conversation and timeline' })
    expect(within(thread).getByText(/Agent draft · internal · draft open/)).toBeInTheDocument()
    expect(within(thread).getByText(/^Guest · /)).toBeInTheDocument()
  })

  it('while Lena talks to the guest, Aylin cannot answer until she takes it over from her', async () => {
    const user = userEvent.setup()
    const sent: Sent[] = []
    renderCase({ ...NEEDS_YOU, status: 'in_progress', needs_you_reason: null, taken_over_by_id: LENA, taken_over_at: '2026-11-28T17:10:00+01:00' }, sent)
    expect(screen.getByRole('status')).toHaveTextContent('Lena Hartmann is talking to the guest.')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Take over from Lena Hartmann' }))
    expect(sent).toEqual([{ type: 'staff.tookOver' }])
    expect(screen.getByLabelText('Agent draft')).toBeInTheDocument()
  })
})
