// The case view on its own (it takes props and reaches no module): can a
// colleague take over, have the agent change its draft, edit and send it, by
// keyboard too, and does the screen stay read only while someone else talks to
// the guest.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ThemeProvider } from '../../../ui'
import { CaseView, type CaseViewProps } from '../CaseView'
import { caseActions } from '../logic/caseActions'
import { caseTimeline } from '../logic/timeline'
import { aCase, aMessage, anEvent, AYLIN, LENA } from '../logic/__tests__/rows'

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

/** The agent's changes, as a scripted model would give them. */
const CHANGED = { shorter: 'Technician at 19:15.', warmer: 'Hi, so sorry! A technician comes at 19:15.', translate: 'Ciao, un tecnico arriva alle 19:15.' }

/** The view with the case state a takeover would bring, recording what the colleague sends. */
function Harness({ initial, sent, language = null, translations = new Map() }: { initial: typeof NEEDS_YOU; sent: Sent[]; language?: string | null; translations?: Map<string, string> }) {
  const [c, setC] = useState(initial)
  const props: CaseViewProps = {
    c,
    stay: undefined,
    holderName: c.taken_over_by_id === LENA ? 'Lena Hartmann' : null,
    myName: 'Aylin Demir',
    actions: caseActions(c, ME),
    timeline: caseTimeline([GUEST, DRAFT], []),
    draft: DRAFT,
    guestLanguage: language,
    translations,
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
    onCallGuest: () => sent.push({ type: 'call' }),
    onChangeDraft: async (text, how) => {
      sent.push({ type: `draft.${how}`, text })
      return CHANGED[how]
    },
    onResolve: async (reason) => {
      sent.push({ type: 'staff.resolved', text: reason })
      setC({ ...c, status: 'resolved', needs_you_reason: null })
      return true
    },
  }
  return <CaseView {...props} />
}

const renderCase = (initial: typeof NEEDS_YOU, sent: Sent[] = [], more: { language?: string; translations?: Map<string, string> } = {}) =>
  render(
    <ThemeProvider storage={null}>
      <Harness initial={initial} sent={sent} {...more} />
    </ThemeProvider>,
  )

const MINE = { ...NEEDS_YOU, status: 'in_progress' as const, needs_you_reason: null, taken_over_by_id: AYLIN, taken_over_at: '2026-11-28T17:10:00+01:00' }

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
    await user.tab() // Shorter
    await user.tab() // Warmer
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

  it('Aylin has the agent make its draft warmer, then puts it in Italian, and sends that', async () => {
    const user = userEvent.setup()
    const sent: Sent[] = []
    renderCase(MINE, sent, { language: 'it' })
    await user.click(screen.getByRole('button', { name: 'Warmer' }))
    expect(screen.getByLabelText('Agent draft')).toHaveValue(CHANGED.warmer)
    await user.click(screen.getByRole('button', { name: 'Italian' }))
    expect(screen.getByLabelText('Agent draft')).toHaveValue(CHANGED.translate)
    await user.click(screen.getByRole('button', { name: 'Send as Aylin' }))

    expect(sent).toEqual([
      { type: 'draft.warmer', text: DRAFT.body },
      { type: 'draft.translate', text: CHANGED.warmer },
      { type: 'draft.sent', text: CHANGED.translate },
    ])
  })

  it('a guest who writes English gets no translate button; Call guest is offered', async () => {
    const user = userEvent.setup()
    const sent: Sent[] = []
    renderCase(MINE, sent, { language: 'en' })
    expect(within(screen.getByRole('group', { name: 'Change the draft' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Shorter', 'Warmer', 'Dismiss draft'])
    await user.click(screen.getByRole('button', { name: 'Call guest' }))
    expect(sent).toEqual([{ type: 'call' }])
  })

  it('a guest message in another language shows in English, marked translated, with her own words under it', () => {
    renderCase(MINE, [], { language: 'it', translations: new Map([['m-m1', 'In English: can a real person help?']]) })
    const thread = screen.getByRole('list', { name: 'Conversation and timeline' })
    expect(within(thread).getByText(/^Guest · translated · /)).toBeInTheDocument()
    expect(within(thread).getByText('In English: can a real person help?')).toBeInTheDocument()
    expect(within(thread).getByText(GUEST.body)).toHaveAttribute('lang', 'it')
  })

  it('Resolve case asks for a reason first, and closes the case with the reason Aylin typed', async () => {
    const user = userEvent.setup()
    const sent: Sent[] = []
    renderCase(MINE, sent)

    await user.click(screen.getByRole('button', { name: 'Resolve case' }))
    const confirm = screen.getByRole('button', { name: 'Confirm resolve' })
    expect(confirm).toBeDisabled()

    await user.type(screen.getByLabelText('Reason for closing'), 'Spoke by phone, guest is inside')
    await user.click(confirm)

    expect(sent).toEqual([{ type: 'staff.resolved', text: 'Spoke by phone, guest is inside' }])
    expect(screen.queryByRole('button', { name: 'Resolve case' })).not.toBeInTheDocument()
  })

  it('renders clickable Playbook Brain citation links on knowledge_used timeline entries', () => {
    const used = anEvent({
      id: 42,
      case_id: MINE.id,
      occurred_at: '2026-11-28T17:02:00+01:00',
      kind: 'knowledge_used',
      summary: 'Checked Playbook Brain (Internet): Kanalblick 1.2 internet',
      data: {
        topic: 'Internet',
        sources: [{ id: 'knowledge:kb-wifi', title: 'Kanalblick 1.2 internet', kind: 'Knowledge entry', needsChecking: true }],
      },
    })
    render(
      <MemoryRouter>
        <ThemeProvider storage={null}>
          <CaseView
            c={MINE}
            stay={undefined}
            holderName={null}
            myName="Aylin Demir"
            actions={caseActions(MINE, ME)}
            timeline={caseTimeline([GUEST], [used])}
            draft={null}
            guestLanguage={null}
            translations={new Map()}
            busy={false}
            error={null}
            onTakeOver={() => {}}
            onHandBack={() => {}}
            onSendDraft={() => {}}
            onDismissDraft={() => {}}
            onReply={() => {}}
            onCallGuest={() => {}}
            onChangeDraft={async () => null}
            onResolve={() => {}}
          />
        </ThemeProvider>
      </MemoryRouter>,
    )
    const link = screen.getByRole('link', { name: 'Kanalblick 1.2 internet · check' })
    expect(link).toHaveAttribute('href', '/admin/playbook?view=brain&node=knowledge%3Akb-wifi')
  })

  it('keeps prior resolved cases collapsed until expanded', async () => {
    const user = userEvent.setup()
    const priorMsg = aMessage({ id: 'm0', case_id: 'C-1970', created_at: '2026-11-27T08:15:00+01:00', body: 'Coffee machine stays cold.' })
    render(
      <ThemeProvider storage={null}>
        <CaseView
          c={MINE}
          stay={undefined}
          holderName={null}
          myName="Aylin Demir"
          actions={caseActions(MINE, ME)}
          priorCases={[{ caseId: 'C-1970', title: 'Coffee machine', status: 'resolved', items: caseTimeline([priorMsg], []) }]}
          timeline={caseTimeline([GUEST], [])}
          draft={null}
          guestLanguage={null}
          translations={new Map()}
          busy={false}
          error={null}
          onTakeOver={() => {}}
          onHandBack={() => {}}
          onSendDraft={() => {}}
          onDismissDraft={() => {}}
          onReply={() => {}}
          onCallGuest={() => {}}
          onChangeDraft={async () => null}
          onResolve={() => {}}
        />
      </ThemeProvider>,
    )
    const summary = screen.getByText(/C-1970 · Coffee machine/)
    const details = summary.closest('details')
    expect(details).not.toHaveAttribute('open')
    await user.click(summary)
    expect(details).toHaveAttribute('open')
    expect(screen.getByText('Coffee machine stays cold.')).toBeVisible()
  })

  it('shows the short handover note after taking over, keeping the live conversation clean beforehand', async () => {
    const user = userEvent.setup()
    renderCase(NEEDS_YOU)
    expect(screen.queryByLabelText('Handover note')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Take over' }))
    expect(screen.getByLabelText('Handover note')).toHaveTextContent('Reset failed twice.')
  })
})
