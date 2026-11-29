// The voice screen with a fake voice (the test speaks for the guest, and what
// the agent says is recorded, not played) and a stand-in casework behind the
// real outbox: each turn sent comes back as the guest's message and the
// agent's reply, the way Realtime brings them. Can the guest press the Arbio
// Helios orb to start speaking and press again to stop speaking, interrupt
// Arbio, ask for a person, and read the transcript, by keyboard and screen
// reader too.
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
    const messages: LiveRows<MessageRow> = { rows, loading: false, connection: 'live' as LiveRows<MessageRow>['connection'], error: null, reload: async () => {} }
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
const orbIs = (doing: 'ready' | 'listening' | 'thinking' | 'speaking') =>
  waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(`Arbio is ${doing}`))

/** The guest's turn is on its way: the screen says it waits for Arbio. */
const waitingForArbio = () => waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Waiting for Arbio'))

/** The guest presses to start speaking, says `text`, and presses to stop speaking. */
async function speakTurn(user: ReturnType<typeof userEvent.setup>, voice: FakeVoice, text: string) {
  await user.click(screen.getByRole('button', { name: /Press to start speaking/ }))
  await orbIs('listening')
  act(() => voice.say(text))
  await user.click(screen.getByRole('button', { name: /Press to stop speaking/ }))
}

/** Arbio has finished its greeting and rests in Ready. */
async function greeted(voice: FakeVoice) {
  await orbIs('speaking')
  act(() => voice.finishSpeaking())
  await orbIs('ready')
}

describe('talking to the agent', () => {
  it('Arbio greets first with the mic closed, waits for Press to start speaking, flushes on Press to stop speaking, and speaks the reply', async () => {
    const user = userEvent.setup()
    const voice = fakeVoice()
    const { sent, answer } = setup(voice)
    await orbIs('speaking')
    expect({ spoken: voice.spoken, listening: voice.listening(), line: screen.getByText(GREETING).tagName }).toEqual({ spoken: [GREETING], listening: false, line: 'P' })

    act(() => voice.finishSpeaking())
    await orbIs('ready')
    expect(voice.listening()).toBe(false)
    expect(screen.getByText('Press to start speaking')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Ready · Press to start speaking' }))
    await orbIs('listening')
    expect(voice.listening()).toBe(true)
    expect(screen.getByText('Press to stop speaking')).toBeVisible()

    act(() => voice.say('The heating is off'))
    expect(sent).toEqual([])
    // Their words show small under the orb as they arrive.
    expect(screen.getByTestId('heard')).toHaveTextContent('The heating is off')
    act(() => voice.goQuiet())
    expect(await screen.findByRole('status')).toHaveTextContent('Done? Press to stop speaking')

    await user.click(screen.getByRole('button', { name: 'Listening · Press to stop speaking' }))
    await waitFor(() => expect(sent).toEqual([{ text: 'The heating is off', channel: 'voice' }]))
    await waitingForArbio()
    expect(voice.listening()).toBe(false)
    expect(screen.getByText('Waiting for Arbio…')).toBeVisible()

    await answer()
    await orbIs('speaking')
    expect(screen.queryByText('Waiting for Arbio…')).toBeNull()
    expect({ spoken: voice.spoken.at(-1), shown: screen.queryByText(REPLY), ownWords: screen.queryByText('The heating is off'), listening: voice.listening() }).toEqual({
      spoken: REPLY,
      shown: null,
      ownWords: null,
      listening: false,
    })

    act(() => voice.finishSpeaking())
    await orbIs('ready')
    expect(screen.getByText('Press to start speaking')).toBeVisible()
  })

  it('pressing the orb by keyboard while Arbio speaks stops it and starts listening; pressing with nothing said stops cleanly', async () => {
    const user = userEvent.setup()
    const voice = fakeVoice()
    setup(voice)
    await orbIs('speaking')

    screen.getByRole('button', { name: 'Speaking · Press to start speaking' }).focus()
    await user.keyboard(' ')
    await orbIs('listening')
    expect(voice.listening()).toBe(true)
    expect(screen.getByRole('button', { name: 'Listening · Press to stop speaking' })).toHaveAttribute('aria-pressed', 'true')

    await user.keyboard('{Enter}')
    await orbIs('ready')
    const orb = screen.getByRole('button', { name: 'Ready · Press to start speaking' })
    expect({ pressed: orb.getAttribute('aria-pressed'), listening: voice.listening() }).toEqual({ pressed: 'false', listening: false })

    await user.keyboard('{Enter}')
    await orbIs('listening')
    expect(voice.listening()).toBe(true)
  })

})

describe('a reply that cannot be spoken', () => {
  it('is shown on the screen instead, so the guest still gets the answer and can speak again', async () => {
    const user = userEvent.setup()
    const voice = fakeVoice({ refuseSpeech: true })
    const { answer } = setup(voice)
    await orbIs('ready')
    await speakTurn(user, voice, 'The heating is off')
    await waitingForArbio()
    await answer()
    expect(await screen.findByText(REPLY)).toBeVisible()
    expect(screen.getByRole('button', { name: /Press to start speaking/ })).toBeEnabled()
  })
})

describe('talk to a person', () => {
  it('appears only once the conversation is not going well, and asks for a person when tapped', async () => {
    const user = userEvent.setup()
    const voice = fakeVoice()
    const { sent, answer } = setup(voice)
    await greeted(voice)

    for (const turn of ['The heating is off', 'It is still cold']) {
      await speakTurn(user, voice, turn)
      await waitingForArbio()
      await answer()
      await orbIs('speaking')
      act(() => voice.finishSpeaking())
      await orbIs('ready')
    }
    expect(screen.queryByRole('button', { name: 'Talk to a person' })).toBeNull()

    await speakTurn(user, voice, 'Nothing works here')
    await waitingForArbio()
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

  it('without the microphone, pressing to speak says so and offers typing without listening', async () => {
    const user = userEvent.setup()
    const voice = fakeVoice({ refuse: 'no_mic' })
    setup(voice)
    await greeted(voice)
    await user.click(screen.getByRole('button', { name: /Press to start speaking/ }))
    expect(await screen.findByText(/microphone is off/)).toBeVisible()
    expect({ typing: screen.getByRole('link', { name: 'Type instead' }).getAttribute('href'), listening: voice.listening() }).toEqual({ typing: '/stay/chat', listening: false })
  })

  it('when the voice connection dropped the guest can try again', async () => {
    const user = userEvent.setup()
    const voice = fakeVoice({ refuse: 'unavailable' })
    setup(voice)
    await greeted(voice)
    await user.click(screen.getByRole('button', { name: /Press to start speaking/ }))
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeVisible()
  })

  it('without voice on the server there is no trying again', async () => {
    const user = userEvent.setup()
    const voice = fakeVoice({ refuse: 'off' })
    setup(voice)
    await greeted(voice)
    await user.click(screen.getByRole('button', { name: /Press to start speaking/ }))
    await screen.findByText(/isn’t available/)
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })
})
