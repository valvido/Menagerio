// The Gradium adapter with the browser's mic, sockets and speaker handed in as
// stand-ins: when a pass is fetched, what goes over the socket, and that every
// way a reply ends leaves no socket open and nothing playing.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createGradiumVoice, MAX_SPOKEN_CHARS, spokenPart, type Mic, type SocketLike, type Speaker } from '../gradium.ts'
import { VoiceError, type VoicePass } from '../types.ts'

const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

class FakeSocket implements SocketLike {
  readyState = 0
  sent: { type: string; [k: string]: unknown }[] = []
  closed = false
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: (() => void) | null = null
  onclose: (() => void) | null = null
  readonly url: string
  constructor(url: string) {
    this.url = url
  }
  send(data: string) {
    this.sent.push(JSON.parse(data))
  }
  close() {
    this.closed = true
    this.readyState = 3
  }
  open() {
    this.readyState = 1
    this.onopen?.()
  }
  receive(message: unknown) {
    this.onmessage?.({ data: typeof message === 'string' ? message : JSON.stringify(message) })
  }
  types() {
    return this.sent.map((m) => m.type)
  }
}

/** One second of quiet speech at 48 kHz, as base64 16-bit PCM. */
const AUDIO = btoa(String.fromCharCode(...new Uint8Array(new Int16Array(4800).fill(1000).buffer)))
const quietStep = { type: 'step', vad: [{ horizon_s: 3, inactivity_prob: 0.9 }] }

function setup(options: { mic?: Promise<Mic>; pass?: () => Promise<VoicePass> } = {}) {
  const log: string[] = []
  const sockets: FakeSocket[] = []
  const played: { at: number; ended: () => void; stopped: boolean }[] = []
  const mic = { closed: false, listener: null as ((s: Float32Array) => void) | null }
  let passes = 0
  const speaker: Speaker = {
    resume: async () => void log.push('speaker'),
    now: () => 0,
    play(_samples, _rate, at, onEnded) {
      const p = { at, ended: onEnded, stopped: false }
      played.push(p)
      return { duration: 0.1, stop: () => void (p.stopped = true) }
    },
  }
  const voice = createGradiumVoice({
    getPass:
      options.pass ??
      (async () => {
        log.push('pass')
        passes++
        return { token: `t${passes}`, expiresAt: '', sttUrl: 'wss://g/asr', ttsUrl: 'wss://g/tts', voiceId: 'v1' }
      }),
    openMic: () => {
      log.push('mic asked')
      return (
        options.mic ??
        Promise.resolve<Mic>({ sampleRate: 48000, onSamples: (l) => void (mic.listener = l), close: () => void (mic.closed = true) })
      ).then((m) => (log.push('mic open'), m))
    },
    openSocket: (url) => {
      log.push(`socket ${url}`)
      const s = new FakeSocket(url)
      sockets.push(s)
      return s
    },
    speaker: () => speaker,
  })
  return { voice, log, sockets, played, mic }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('listening', () => {
  it('fetches the short-lived pass only after the guest answered the mic prompt, right before the socket opens', async () => {
    let allow: (m: Mic) => void = () => {}
    const slowPrompt = new Promise<Mic>((resolve) => (allow = resolve))
    const { voice, log, sockets } = setup({ mic: slowPrompt })
    const listening = voice.listen({ onPartial: () => {}, onTurn: () => {} })
    await settle()
    const whilePrompting = [...log]

    allow({ sampleRate: 48000, onSamples: () => {}, close: () => {} })
    await settle()
    sockets[0].open()
    await listening
    expect({ whilePrompting, after: log }).toEqual({
      whilePrompting: ['mic asked'],
      after: ['mic asked', 'mic open', 'pass', 'socket wss://g/asr?token=t1'],
    })
  })

  it('when no pass is given, the mic is closed again and the reason comes back', async () => {
    const { voice, mic } = setup({ pass: () => Promise.reject(new VoiceError('off')) })
    const result = await voice.listen({ onPartial: () => {}, onTurn: () => {} }).catch((e: VoiceError) => e.reason)
    expect({ result, micClosed: mic.closed }).toEqual({ result: 'off', micClosed: true })
  })

  it('sets up, holds audio until ready, flushes at a pause and reports the turn; stray frames are ignored', async () => {
    const { voice, sockets, mic } = setup()
    const turns: string[] = []
    const listening = voice.listen({ onPartial: () => {}, onTurn: (t) => turns.push(t) })
    await settle()
    const ws = sockets[0]
    ws.open()
    await listening
    mic.listener!(new Float32Array(48000 * 0.2)) // 200 ms: two full frames before ready
    const beforeReady = ws.types()
    ws.receive('not json')
    ws.receive({ type: 'ready' })
    ws.receive({ type: 'text', text: 'Hello' })
    ws.receive(quietStep)
    ws.receive(quietStep)
    ws.receive(quietStep)
    ws.receive({ type: 'flushed', flush_id: 1 })
    expect({ beforeReady, after: ws.types(), setup: ws.sent[0], turns }).toEqual({
      beforeReady: ['setup'],
      after: ['setup', 'audio', 'audio', 'flush'],
      setup: { type: 'setup', model_name: 'default', input_format: 'pcm', json_config: { language: 'any', delay_in_frames: 10 } },
      turns: ['Hello'],
    })
  })

  it('stop() ends the stream, closes the socket and the mic', async () => {
    const { voice, sockets, mic } = setup()
    const listening = voice.listen({ onPartial: () => {}, onTurn: () => {} })
    await settle()
    sockets[0].open()
    ;(await listening).stop()
    expect({ last: sockets[0].types().at(-1), closed: sockets[0].closed, mic: mic.closed }).toEqual({ last: 'end_of_stream', closed: true, mic: true })
  })
})

describe('speaking', () => {
  async function speaking(text = 'The cleaner is on her way.') {
    const s = setup()
    const speech = s.voice.speak(text)
    await settle()
    s.sockets[0].open()
    return { ...s, speech, ws: s.sockets[0] }
  }

  it('sends the reply and plays its audio in order, then is done once the last chunk has played', async () => {
    const { speech, ws, played } = await speaking()
    ws.receive({ type: 'ready' })
    ws.receive({ type: 'audio', audio: AUDIO })
    ws.receive('{broken')
    ws.receive({ type: 'audio', audio: AUDIO })
    ws.receive({ type: 'end_of_stream' })
    let done = false
    void speech.done.then(() => (done = true))
    played[0].ended()
    await settle()
    const afterFirst = done
    played[1].ended()
    await settle()
    expect({ sent: ws.sent, starts: played.map((p) => Math.round(p.at * 100) / 100), afterFirst, done, closed: ws.closed }).toEqual({
      sent: [{ type: 'setup', model_name: 'default', voice_id: 'v1', output_format: 'pcm' }, { type: 'text', text: 'The cleaner is on her way.' }, { type: 'end_of_stream' }],
      starts: [0.05, 0.15],
      afterFirst: false,
      done: true,
      closed: true,
    })
  })

  it('an error from Gradium mid-reply fails it, closes the socket and silences what was scheduled', async () => {
    const { speech, ws, played } = await speaking()
    ws.receive({ type: 'audio', audio: AUDIO })
    ws.receive({ type: 'error', message: 'boom', code: 1011 })
    const result = await speech.done.then(() => 'done', (e: VoiceError) => e.reason)
    expect({ result, closed: ws.closed, stopped: played.map((p) => p.stopped) }).toEqual({ result: 'unavailable', closed: true, stopped: [true] })
  })

  it('no audio within 5 seconds gives the reply up and closes the socket', async () => {
    vi.useFakeTimers()
    const { speech, ws } = await speaking()
    const result = speech.done.then(() => 'done', (e: VoiceError) => e.reason)
    await vi.advanceTimersByTimeAsync(5001)
    expect({ result: await result, closed: ws.closed }).toEqual({ result: 'unavailable', closed: true })
  })

  it('stop() when the guest talks over it closes the socket, silences the audio and settles quietly', async () => {
    const { speech, ws, played } = await speaking()
    ws.receive({ type: 'audio', audio: AUDIO })
    speech.stop()
    expect({ result: await speech.done.then(() => 'done'), closed: ws.closed, stopped: played.map((p) => p.stopped) }).toEqual({ result: 'done', closed: true, stopped: [true] })
  })

  it('a very long reply is cut after the last sentence that fits; it is on screen in full', () => {
    const long = 'Short one. '.repeat(200)
    const part = spokenPart(long)
    expect({ fits: part.length <= MAX_SPOKEN_CHARS, endsWithSentence: part.endsWith('one.'), short: spokenPart('Hi.') }).toEqual({ fits: true, endsWithSentence: true, short: 'Hi.' })
  })
})
