import { describe, expect, it } from 'vitest'
import { createVoice, gradiumVoice } from '../index.ts'

type Call = { url: string; headers: Record<string, string> }

/** A stand-in for Gradium's token endpoint that answers with `answer` and records each request. */
function gradium(answer: () => Promise<Response>) {
  const calls: Call[] = []
  const voice = gradiumVoice({
    apiKey: 'secret-key',
    fetch: (url, init) => {
      calls.push({ url, headers: init.headers as Record<string, string> })
      return answer()
    },
  })
  return { voice, calls }
}

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }))

describe('a pass to Gradium', () => {
  it('trades the key for a single-use token, sent in the x-api-key header, and names the sockets to open', async () => {
    const { voice, calls } = gradium(() => json({ token: 'tok-1', expires_at: '2026-11-28T15:42:17Z' }))
    expect({ result: await voice.pass(), calls }).toEqual({
      result: {
        ok: true,
        pass: {
          token: 'tok-1',
          expiresAt: '2026-11-28T15:42:17Z',
          sttUrl: 'wss://api.gradium.ai/api/speech/asr',
          ttsUrl: 'wss://api.gradium.ai/api/speech/tts',
          voiceId: 'Bla6SbVMczYnOhfK',
        },
      },
      calls: [{ url: 'https://api.gradium.ai/api/api-keys/token', headers: { 'x-api-key': 'secret-key' } }],
    })
  })

  it('another region moves both the token request and the sockets', async () => {
    const calls: string[] = []
    const voice = gradiumVoice({ apiKey: 'k', apiUrl: 'https://eu.api.gradium.ai/api/', voiceId: 'v-2', fetch: (url) => (calls.push(url), json({ token: 't' })) })
    const result = await voice.pass()
    expect({ calls, pass: result.ok && result.pass }).toEqual({
      calls: ['https://eu.api.gradium.ai/api/api-keys/token'],
      pass: { token: 't', expiresAt: '', sttUrl: 'wss://eu.api.gradium.ai/api/speech/asr', ttsUrl: 'wss://eu.api.gradium.ai/api/speech/tts', voiceId: 'v-2' },
    })
  })

  it.each([
    ['Gradium refuses the key', () => json({ detail: 'invalid key' }, 401)],
    ['Gradium fails', () => json({}, 500)],
    ['the answer has no token', () => json({ expires_at: 'x' })],
    ['the answer is not JSON', () => Promise.resolve(new Response('<html>', { status: 200 }))],
    ['Gradium cannot be reached', () => Promise.reject(new TypeError('fetch failed'))],
  ])('%s: unavailable, never a throw', async (_, answer) => {
    expect(await gradium(answer).voice.pass()).toEqual({ ok: false, reason: 'unavailable' })
  })
})

describe('which voice runs', () => {
  it('without a key voice is off, so the guest types', async () => {
    const voice = createVoice({ GRADIUM_API_KEY: '' })
    expect({ name: voice.name, result: await voice.pass() }).toEqual({ name: 'off', result: { ok: false, reason: 'off' } })
  })

  it('with a key it is Gradium', () => {
    expect(createVoice({ GRADIUM_API_KEY: 'k' }).name).toBe('gradium')
  })
})
