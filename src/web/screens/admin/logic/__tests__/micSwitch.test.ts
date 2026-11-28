import { describe, expect, it } from 'vitest'
import { fakeVoice } from '../../../../voice/testing'
import { createMicSwitch, type MicState } from '../micSwitch'

/** Lets the mic finish opening. */
const opened = () => new Promise((resolve) => setTimeout(resolve, 0))

function setup(options: Parameters<typeof fakeVoice>[0] = {}) {
  const voice = fakeVoice(options)
  const said: string[] = []
  const states: MicState[] = []
  let opens = 0
  const counted = { ...voice, listen: (...args: Parameters<typeof voice.listen>) => (opens++, voice.listen(...args)) }
  const mic = createMicSwitch(counted, { onPartial: () => {}, onTurn: (text) => said.push(text) }, (s) => states.push(s))
  return { voice, mic, said, states, opens: () => opens }
}

describe("the colleague's mic on a call", () => {
  it('switched on, hears the colleague and says each turn on the call', async () => {
    const { voice, mic, said } = setup()
    mic.on()
    await opened()
    voice.say('Hello Anna, Marek here')
    expect({ state: mic.state(), listening: voice.listening(), said }).toEqual({ state: 'on', listening: true, said: ['Hello Anna, Marek here'] })
  })

  it('switched off while it is still opening, stays closed and says nothing', async () => {
    const { voice, mic, said } = setup()
    mic.on()
    mic.off()
    await opened()
    voice.say('this is private')
    expect({ state: mic.state(), listening: voice.listening(), said }).toEqual({ state: 'off', listening: false, said: [] })
  })

  it('a second press while it opens switches it off, and never opens a second mic', async () => {
    const { voice, mic, opens } = setup()
    mic.toggle()
    mic.toggle()
    await opened()
    expect({ state: mic.state(), listening: voice.listening(), opens: opens() }).toEqual({ state: 'off', listening: false, opens: 1 })
  })

  it('switching on again while it still opens opens only one mic', async () => {
    const { voice, mic, opens } = setup()
    mic.on()
    mic.on()
    await opened()
    expect({ state: mic.state(), listening: voice.listening(), opens: opens() }).toEqual({ state: 'on', listening: true, opens: 1 })
  })

  it('off, then on again before the first one opened: only the newest mic listens', async () => {
    const { voice, mic, said, opens } = setup()
    mic.on()
    mic.off()
    mic.on()
    await opened()
    voice.say('Anna, the technician comes at nine')
    expect({ state: mic.state(), listening: voice.listening(), said, opens: opens() }).toEqual({
      state: 'on',
      listening: true,
      said: ['Anna, the technician comes at nine'],
      opens: 2,
    })
  })

  it('without a mic says so, and switching off keeps saying so', async () => {
    const { mic, states } = setup({ refuse: 'no_mic' })
    mic.on()
    await opened()
    mic.off()
    expect({ state: mic.state(), states }).toEqual({ state: 'unavailable', states: ['opening', 'unavailable'] })
  })
})
