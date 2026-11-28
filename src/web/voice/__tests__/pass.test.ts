import { describe, expect, it } from 'vitest'
import { createPassKeeper, PASS_FRESH_MS } from '../pass.ts'
import type { VoicePass } from '../types.ts'

const pass = (token: string): VoicePass => ({ token, expiresAt: '', sttUrl: 'wss://g/asr', ttsUrl: 'wss://g/tts', voiceId: 'v' })

/** A server that hands out pass-1, pass-2, … and a clock the test moves. */
function setup() {
  let issued = 0
  let time = 0
  const keeper = createPassKeeper(
    async () => pass(`pass-${++issued}`),
    () => time,
  )
  return { keeper, wait: (ms: number) => (time += ms) }
}

describe('the pass a voice socket opens with', () => {
  it('the pass fetched up front is used when the socket opens right away', async () => {
    const { keeper, wait } = setup()
    await keeper.check()
    wait(PASS_FRESH_MS)
    expect((await keeper.take()).token).toBe('pass-1')
  })

  it('a guest who takes long to allow the microphone still gets a fresh pass, not the one that expired meanwhile', async () => {
    const { keeper, wait } = setup()
    await keeper.check()
    wait(8_000)
    expect((await keeper.take()).token).toBe('pass-2')
  })

  it('a pass is used for one socket only', async () => {
    const { keeper } = setup()
    await keeper.check()
    expect([(await keeper.take()).token, (await keeper.take()).token]).toEqual(['pass-1', 'pass-2'])
  })

  it('a refused pass up front is told at once, before the microphone is asked for', async () => {
    const keeper = createPassKeeper(
      async () => {
        throw new Error('off')
      },
      () => 0,
    )
    await expect(keeper.check()).rejects.toThrow('off')
  })
})
