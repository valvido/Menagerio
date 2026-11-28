// Unregistered guest "Can't get in?" screen with a fake voice: can someone who
// cannot sign in press the Arbio Helios orb to start and stop speaking, hear
// Arbio ask for their booking details, and fall back to typing when the mic is off.
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ThemeProvider } from '../../../ui'
import { fakeVoice, type FakeVoice } from '../../../voice/testing'
import { HelpView } from '../HelpView'

function renderHelp(voice: FakeVoice) {
  render(
    <ThemeProvider storage={null}>
      <MemoryRouter initialEntries={['/help']}>
        <Routes>
          <Route path="/help" element={<HelpView loading={false} session={null} voice={voice} askForHelp={async () => ({ status: 'not_found' })} />} />
          <Route path="/login" element={<p>Sign in</p>} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('unregistered guest voice help', () => {
  it('press to start speaking opens the mic, press to stop speaking flushes the turn and Arbio speaks its reply', async () => {
    const user = userEvent.setup()
    const voice = fakeVoice()
    renderHelp(voice)

    expect(screen.getByText('Press to start speaking')).toBeVisible()
    expect(voice.listening()).toBe(false)

    await user.click(screen.getByRole('button', { name: 'Press to start speaking' }))
    await waitFor(() => expect(voice.listening()).toBe(true))
    expect(screen.getByText('Press to stop speaking')).toBeVisible()

    act(() => voice.say('My door code is not working'))
    act(() => voice.goQuiet())
    expect(await screen.findByRole('status')).toHaveTextContent('Done? Press to stop speaking')

    await user.click(screen.getByRole('button', { name: 'Press to stop speaking' }))

    await waitFor(() => expect(voice.listening()).toBe(false))
    expect(screen.getByRole('log', { name: 'Conversation' })).toHaveTextContent(/My door code is not working.*last name on the booking/i)
    await waitFor(() => expect(voice.spoken.at(-1)).toMatch(/last name on the booking/i))
    expect(screen.getByRole('status')).toHaveTextContent('Arbio is speaking')

    act(() => voice.finishSpeaking())
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Arbio is ready'))
    expect(screen.getByText('Press to start speaking')).toBeVisible()
  })

  it('without a microphone the screen tells the guest and typing still works below', async () => {
    const user = userEvent.setup()
    const voice = fakeVoice({ refuse: 'no_mic' })
    renderHelp(voice)

    await user.click(screen.getByRole('button', { name: 'Press to start speaking' }))
    expect(await screen.findByText(/Microphone is off/)).toBeVisible()
    expect(voice.listening()).toBe(false)

    await user.type(screen.getByLabelText('Message'), 'Locked out')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(screen.getByRole('log', { name: 'Conversation' })).toHaveTextContent(/Locked out.*last name on the booking/i)
  })
})
