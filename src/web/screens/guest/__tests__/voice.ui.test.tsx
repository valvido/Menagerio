// The voice screen with a fake voice (the test speaks for the guest, and what
// the agent says is recorded, not played) and a stand-in casework behind the
// real outbox: each turn sent comes back as the guest's message and the
// agent's reply, the way Realtime brings them. Can the guest talk, be heard
// back, end their turn by tapping the orb, interrupt and pause, ask for a
// person, and read the transcript, by keyboard and screen reader too.
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, useSyncExternalStore } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router'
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
  let replies = 0

  const outbox = createOutbox({
    send: (m) =>
      new Promise<void>((resolve) => {
        sent.push({ text: m.text, channel: m.channel ?? 'chat' })
        held.push(() => {
          replies += 1
          // Each reply says something new: an agent repeating itself is a reason to offer a person.
          const reply = replies === 1 ? REPLY : `${REPLY} Update ${replies}.`
          setRows((rows) => [...rows, row(`m${++n}`, 'guest', m.text), row(`m${++n}`, 'agent', reply)])
          resolve()
        })
      }),
  })

  function Harness() {
    const [rows, set] = useState<MessageRow[]>([row('m0', 'agent', 'Welcome to Lindenhof!')])
    setRows = set
    const pending = useSyncExternalStore(outbox.subscribe, outbox.pending)
    const messages: LiveRows<MessageRow> = { rows, loading: false, connection: 'live' as LiveRows<MessageRow>['connection'], error: null, reload: () => {} }
    return <VoiceScreen messages={messages} events={[]} outbox={outbox} pending={pending} voice={voice} guestName="Carlos" />
  }

  render(
    <ThemeProvider storage={null}>
      <MemoryRouter initialEntries={['/stay/voice']}>
        <Routes>
          <Route path="/stay/voice" element={<Harness />} />
          <Route path="/stay/chat" element={<p>The chat</p>} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  )
  const answer = () => act(() => held.shift()?.())
  return { sent, answer }
}

const GREETING = 'Hi Carlos, I’m Arbio. What can I help you with?'

/** What the screen tells a screen reader the orb is doing. */
const orbIs = (doing: 'listening' | 'thinking' | 'speaking' | 'paused') =>
  waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(`Arbio is ${doing}`))

/** The guest says `text` and taps the orb to send it. */
async function sayAndSend(voice: FakeVoice, text: string) {
  act(() => voice.say(text))
  await userEvent.click(screen.getByRole('button', { name: /tap when you’re done/ }))
}

/** Arbio has finished its greeting: the mic opens (or fails to) only then. */
async function afterGreeting(voice: FakeVoice) {
  await orbIs('speaking')
  act(() => voice.finishSpeaking())
}

/** Arbio has greeted the guest and listens. */
async function greeted(voice: FakeVoice) {
  await orbIs('speaking')
  act(() => voice.finishSpeaking())
  await orbIs('listening')
}

describe('talking to the agent', () => {
  it('Arbio speaks first with the mic closed, then listens; the guest’s turn goes to casework as voice when they tap the orb, and the reply is spoken', async () => {
    const voice = fakeVoice()
    const { sent, answer } = setup(voice)
    await orbIs('speaking')
    expect({ spoken: voice.spoken, listening: voice.listening(), line: screen.getByText(GREETING).tagName }).toEqual({ spoken: [GREETING], listening: false, line: 'P' })
    act(() => voice.finishSpeaking())
    await orbIs('listening')
    expect(voice.listening()).toBe(true)

    act(() => voice.say('The heating is off'))
    expect(sent).toEqual([])
    act(() => voice.goQuiet())
    expect(await screen.findByRole('status')).toHaveTextContent('Done? Tap the orb to send')

    await userEvent.click(screen.getByRole('button', { name: /tap when you’re done/ }))
    await waitFor(() => expect(sent).toEqual([{ text: 'The heating is off', channel: 'voice' }]))
    await orbIs('thinking')
    expect(voice.listening()).toBe(false)

    await answer()
    await orbIs('speaking')
    expect({ spoken: voice.spoken.at(-1), line: screen.getByText(REPLY).tagName, ownWords: screen.queryByText('The heating is off'), listening: voice.listening() }).toEqual({
      spoken: REPLY,
      line: 'P',
      ownWords: null,
      listening: false,
    })

    act(() => voice.finishSpeaking())
    await orbIs('listening')
  })

  it('tapping the orb by keyboard while Arbio speaks stops it and listens; tapping with nothing said pauses, and tapping again listens', async () => {
    const user = userEvent.setup()
    const voice = fakeVoice()
    setup(voice)
    await orbIs('speaking')

    screen.getByRole('button', { name: 'Speaking · tap to interrupt' }).focus()
    await user.keyboard(' ')
    await orbIs('listening')
    expect(voice.listening()).toBe(true)

    await user.keyboard('{Enter}')
    await orbIs('paused')
    const orb = screen.getByRole('button', { name: 'Paused · tap to talk' })
    expect({ pressed: orb.getAttribute('aria-pressed'), listening: voice.listening() }).toEqual({ pressed: 'true', listening: false })

    await user.keyboard('{Enter}')
    await orbIs('listening')
    expect(voice.listening()).toBe(true)
  })

  it('the transcript shows only when the guest asks for it', async () => {
    const user = userEvent.setup()
    const voice = fakeVoice()
    const { answer } = setup(voice)
    await greeted(voice)
    await sayAndSend(voice, 'The heating is off')
    await orbIs('thinking')
    await answer()
    expect(screen.queryByRole('log', { name: 'Conversation' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Show text' }))
    expect(screen.getByRole('log', { name: 'Conversation' })).toHaveTextContent(/The heating is off.*sent a technician/)
    expect(screen.getByRole('button', { name: 'Hide text' })).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('talk to a person', () => {
  it('appears only once the conversation is not going well, and asks for a person when tapped', async () => {
    const user = userEvent.setup()
    const voice = fakeVoice()
    const { sent, answer } = setup(voice)
    await greeted(voice)

    for (const turn of ['The heating is off', 'It is still cold']) {
      await sayAndSend(voice, turn)
      await orbIs('thinking')
      await answer()
      await orbIs('speaking')
      act(() => voice.finishSpeaking())
      await orbIs('listening')
    }
    expect(screen.queryByRole('button', { name: 'Talk to a person' })).toBeNull()

    await sayAndSend(voice, 'Nothing works here')
    await orbIs('thinking')
    await answer()
    await user.click(await screen.findByRole('button', { name: 'Talk to a person' }))
    expect(sent.at(-1)).toEqual({ text: 'I’d like to talk to a person, please.', channel: 'voice' })
    expect(screen.queryByRole('button', { name: 'Talk to a person' })).toBeNull()
  })
})

describe('typing instead', () => {
  it('Type instead goes to the chat', async () => {
    const user = userEvent.setup()
    const voice = fakeVoice()
    setup(voice)
    await orbIs('speaking')
    await user.click(screen.getByRole('link', { name: 'Type instead' }))
    expect(screen.getByText('The chat')).toBeVisible()
  })

  it('after its greeting, without the microphone Arbio says so and offers typing, and does not listen', async () => {
    const voice = fakeVoice({ refuse: 'no_mic' })
    setup(voice)
    await afterGreeting(voice)
    expect(await screen.findByText(/microphone is off/)).toBeVisible()
    expect({ typing: screen.getByRole('link', { name: 'Type instead' }).getAttribute('href'), listening: voice.listening() }).toEqual({ typing: '/stay/chat', listening: false })
  })

  it('when the voice connection dropped the guest can try again; without voice on the server, not', async () => {
    const voice = fakeVoice({ refuse: 'unavailable' })
    setup(voice)
    await afterGreeting(voice)
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeVisible()
  })

  it('without voice on the server there is no trying again', async () => {
    const voice = fakeVoice({ refuse: 'off' })
    setup(voice)
    await afterGreeting(voice)
    await screen.findByText(/isn’t available/)
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })
})
