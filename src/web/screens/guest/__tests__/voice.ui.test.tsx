// The voice screen with a fake voice (the test speaks for the guest, and what
// the agent says is recorded, not played) and a stand-in casework behind the
// real outbox: each turn sent comes back as the guest's message and the
// agent's reply, the way Realtime brings them. Can the guest talk, be heard
// back, mute, and type instead, by keyboard and screen reader too.
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, useSyncExternalStore } from 'react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { LiveRows, Row } from '../../../live'
import { ThemeProvider } from '../../../ui'
import { fakeVoice, type FakeVoice } from '../../../voice/testing'
import { createOutbox } from '../outbox'
import { VoiceScreen } from '../VoiceScreen'

type Sent = { text: string; channel: 'chat' | 'voice' }
type MessageRow = Row<'messages'>

const row = (id: string, author_kind: MessageRow['author_kind'], body: string): MessageRow =>
  ({ id, author_kind, author_name: null, body, created_at: new Date(Date.parse('2026-11-28T18:00:00Z') + Number(id.slice(1)) * 1000).toISOString(), visibility: 'guest' }) as MessageRow

const REPLY = 'I’ve sent a technician. He’ll be there by 19:30.'

/** Casework's stand-in: holds each turn until the test lets it through, then the guest's message and the reply arrive. */
function setup(voice: FakeVoice) {
  const sent: Sent[] = []
  const held: (() => void)[] = []
  let setRows: (update: (rows: MessageRow[]) => MessageRow[]) => void = () => {}
  let n = 0

  const outbox = createOutbox({
    send: (m) =>
      new Promise<void>((resolve) => {
        sent.push({ text: m.text, channel: m.channel ?? 'chat' })
        held.push(() => {
          setRows((rows) => [...rows, row(`m${++n}`, 'guest', m.text), row(`m${++n}`, 'agent', REPLY)])
          resolve()
        })
      }),
  })

  function Harness() {
    const [rows, set] = useState<MessageRow[]>([row('m0', 'agent', 'Welcome to Lindenhof!')])
    setRows = set
    const pending = useSyncExternalStore(outbox.subscribe, outbox.pending)
    const messages: LiveRows<MessageRow> = { rows, loading: false, connection: 'live' as LiveRows<MessageRow>['connection'], error: null, reload: () => {} }
    return <VoiceScreen messages={messages} events={[]} outbox={outbox} pending={pending} voice={voice} />
  }

  render(
    <ThemeProvider storage={null}>
      <MemoryRouter initialEntries={['/stay/voice']}>
        <Harness />
      </MemoryRouter>
    </ThemeProvider>,
  )
  const answer = () => act(() => held.shift()?.())
  return { sent, answer }
}

describe('talking to the agent', () => {
  it('a spoken turn goes to casework as voice, the orb thinks, then the reply is spoken and shown', async () => {
    const voice = fakeVoice()
    const { sent, answer } = setup(voice)
    expect(await screen.findByRole('img', { name: 'Arbio is listening' })).toBeVisible()

    act(() => voice.say('The heating is off'))
    expect(sent).toEqual([{ text: 'The heating is off', channel: 'voice' }])
    expect(screen.getByRole('img', { name: 'Arbio is thinking' })).toBeVisible()

    await answer()
    expect(await screen.findByRole('img', { name: 'Arbio is speaking' })).toBeVisible()
    expect(voice.spoken).toEqual([REPLY])
    expect(screen.getByRole('log', { name: 'Conversation' })).toHaveTextContent(REPLY)

    act(() => voice.finishSpeaking())
    expect(await screen.findByRole('img', { name: 'Arbio is listening' })).toBeVisible()
  })

  it('talking over the agent stops it and listens again', async () => {
    const voice = fakeVoice()
    const { answer } = setup(voice)
    await screen.findByRole('img', { name: 'Arbio is listening' })
    act(() => voice.say('Hello?'))
    await answer()
    await screen.findByRole('img', { name: 'Arbio is speaking' })

    act(() => voice.startTalking())
    expect(await screen.findByRole('img', { name: 'Arbio is listening' })).toBeVisible()
  })

  it('the mic can be muted and unmuted from the keyboard, and says whether it is muted', async () => {
    const user = userEvent.setup()
    const voice = fakeVoice()
    setup(voice)
    await screen.findByRole('img', { name: 'Arbio is listening' })

    const mute = screen.getByRole('button', { name: 'Mute' })
    mute.focus()
    await user.keyboard(' ')
    expect({ pressed: mute.getAttribute('aria-pressed'), listening: voice.listening() }).toEqual({ pressed: 'true', listening: false })

    await user.keyboard('{Enter}')
    expect(await screen.findByRole('img', { name: 'Arbio is listening' })).toBeVisible()
    expect(mute).toHaveAttribute('aria-pressed', 'false')
  })
})

describe('typing instead', () => {
  it('without the microphone the guest types on the same screen, and still hears the answer', async () => {
    const user = userEvent.setup()
    const voice = fakeVoice({ refuse: 'no_mic' })
    const { sent, answer } = setup(voice)

    const input = await screen.findByRole('textbox', { name: 'Message' })
    expect(screen.getByRole('note')).toHaveTextContent(/microphone/i)
    await user.type(input, 'The heating is off{Enter}')
    expect(sent).toEqual([{ text: 'The heating is off', channel: 'chat' }])

    await answer()
    expect(await screen.findByRole('img', { name: 'Arbio is speaking' })).toBeVisible()
    expect(voice.spoken).toEqual([REPLY])
  })

  it('without voice on the server the guest types and reads the answer, nothing is spoken', async () => {
    const user = userEvent.setup()
    const voice = fakeVoice({ refuse: 'off' })
    const { answer } = setup(voice)

    await user.type(await screen.findByRole('textbox', { name: 'Message' }), 'Hi')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    await answer()

    expect((await screen.findAllByRole('article', { name: 'Arbio' })).at(-1)).toHaveTextContent(REPLY)
    expect(voice.spoken).toEqual([])
  })

  it('the guest can switch to typing by keyboard, and back to talking', async () => {
    const user = userEvent.setup()
    const voice = fakeVoice()
    setup(voice)
    await screen.findByRole('img', { name: 'Arbio is listening' })

    screen.getByRole('button', { name: 'Type instead' }).focus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus()
    expect(voice.listening()).toBe(false)

    await user.click(screen.getByRole('button', { name: 'Talk instead' }))
    expect(await screen.findByRole('img', { name: 'Arbio is listening' })).toBeVisible()
  })

  it('when the voice connection dropped the guest types, and can try talking again; without voice on the server, not', async () => {
    const dropped = fakeVoice({ refuse: 'unavailable' })
    setup(dropped)
    await screen.findByRole('textbox', { name: 'Message' })
    expect(screen.getByRole('button', { name: 'Talk instead' })).toBeVisible()
  })

  it('without voice on the server there is no going back to talking', async () => {
    setup(fakeVoice({ refuse: 'off' }))
    await screen.findByRole('textbox', { name: 'Message' })
    expect(screen.queryByRole('button', { name: 'Talk instead' })).toBeNull()
  })
})
