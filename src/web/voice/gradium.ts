// The real voice adapter: the mic and the speaker, talking to Gradium's
// WebSockets straight from the browser with single-use passes from our
// server (GET /api/voice-token). The API key never reaches the browser.
//   Speech to text:  wss://…/speech/asr, setup → ready → audio… / text, step, flushed
//   Text to speech:  wss://…/speech/tts, setup → text → end_of_stream / audio… end_of_stream
// A pass lives about 4 s, so it is fetched only once everything else is
// ready, right before its socket opens (never before the mic permission prompt).
// The browser's mic, sockets and speaker are injectable, so the order of
// things and the clean-up are tested without a browser (gradium.test.ts).
import { base64ToFloat, createMicEncoder, TTS_RATE } from './pcm.ts'
import { createTurnDetector, type SttMessage } from './turns.ts'
import { VoiceError, type Listening, type ListenHandlers, type Speaking, type Voice, type VoicePass } from './types.ts'

/** The open mic: its samples at its own rate, until close(). */
export type Mic = { sampleRate: number; onSamples(listener: (samples: Float32Array) => void): void; close(): void }

/** The part of a WebSocket the adapter uses. */
export type SocketLike = {
  readonly readyState: number
  send(data: string): void
  close(): void
  onopen: (() => void) | null
  onmessage: ((event: { data: unknown }) => void) | null
  onerror: (() => void) | null
  onclose: (() => void) | null
}

/** A queue of sound on the speaker. */
export type Speaker = {
  /** Wakes the speaker; call it from a tap so the browser lets it play. */
  resume(): Promise<void>
  /** Seconds on the speaker's clock. */
  now(): number
  /** Plays samples at `at` (speaker seconds). Returns how long they last and how to stop them. */
  play(samples: Float32Array, rate: number, at: number, onEnded: () => void): { duration: number; stop(): void }
}

export type GradiumDeps = {
  /** A fresh pass for one socket; throws VoiceError. */
  getPass: () => Promise<VoicePass>
  /** Opens the mic; throws VoiceError('no_mic') when refused. Default: the browser's. */
  openMic?: () => Promise<Mic>
  openSocket?: (url: string) => SocketLike
  speaker?: () => Speaker
  /** The language the guest speaks, if known: en, de, fr, es, pt. Default: Gradium detects it. */
  language?: string
  /** Gives up a reply when no audio came within this long. Default 5 s. */
  firstAudioTimeoutMs?: number
}

const OPEN = 1
/** Frames sent before Gradium is ready are held, up to about 2 s. */
const MAX_HELD_FRAMES = 25
/** Longer replies are cut at a sentence end: they are on screen in full. */
export const MAX_SPOKEN_CHARS = 1200

/** At most MAX_SPOKEN_CHARS, cut after the last full sentence that fits. */
export function spokenPart(text: string): string {
  if (text.length <= MAX_SPOKEN_CHARS) return text
  const head = text.slice(0, MAX_SPOKEN_CHARS)
  const end = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '))
  return end > 0 ? head.slice(0, end + 1) : head
}

const withToken = (url: string, pass: VoicePass) => {
  const u = new URL(url)
  u.searchParams.set('token', pass.token)
  return u.toString()
}

const parse = (data: unknown): { type?: string; [key: string]: unknown } | null => {
  try {
    const value = JSON.parse(String(data)) as unknown
    return value && typeof value === 'object' ? (value as { type?: string }) : null
  } catch {
    return null
  }
}

export function createGradiumVoice(deps: GradiumDeps): Voice {
  const openMic = deps.openMic ?? browserMic
  const openSocket = deps.openSocket ?? ((url: string) => new WebSocket(url) as unknown as SocketLike)
  let speaker: Speaker | null = null
  const theSpeaker = () => (speaker ??= (deps.speaker ?? browserSpeaker)())
  const firstAudioTimeoutMs = deps.firstAudioTimeoutMs ?? 5000

  return {
    prepare() {
      void theSpeaker().resume().catch(() => {})
    },

    async listen(handlers: ListenHandlers): Promise<Listening> {
      // The mic first: its permission prompt can take as long as the guest likes.
      const mic = await openMic()
      let stopped = false
      let socket: SocketLike | null = null
      const stop = () => {
        if (stopped) return
        stopped = true
        mic.close()
        if (socket && socket.readyState === OPEN) {
          try {
            socket.send(JSON.stringify({ type: 'end_of_stream' }))
          } catch {
            // Closing anyway.
          }
        }
        socket?.close()
      }

      let pass: VoicePass
      try {
        pass = await deps.getPass()
      } catch (e) {
        stop()
        throw e instanceof VoiceError ? e : new VoiceError('unavailable')
      }

      const ws = openSocket(withToken(pass.sttUrl, pass))
      socket = ws
      const turns = createTurnDetector()
      const encode = createMicEncoder(mic.sampleRate)
      let ready = false
      const held: string[] = []
      const sendAudio = (audio: string) => ws.send(JSON.stringify({ type: 'audio', audio }))

      await new Promise<void>((resolve, reject) => {
        ws.onopen = () => {
          ws.send(JSON.stringify({ type: 'setup', model_name: 'default', input_format: 'pcm', json_config: { language: deps.language ?? 'any', delay_in_frames: 10 } }))
          resolve()
        }
        ws.onerror = ws.onclose = () => {
          stop()
          reject(new VoiceError('unavailable'))
        }
      })

      ws.onmessage = (event) => {
        const message = parse(event.data) as SttMessage | null
        if (!message || stopped) return
        if (message.type === 'ready') {
          ready = true
          held.splice(0).forEach(sendAudio)
          return
        }
        for (const action of turns.feed(message)) {
          if (action.kind === 'speech') handlers.onSpeech?.()
          else if (action.kind === 'partial') handlers.onPartial(action.text)
          else if (action.kind === 'flush') ws.send(JSON.stringify({ type: 'flush', flush_id: action.id }))
          else if (action.kind === 'turn') handlers.onTurn(action.text)
          else if (action.kind === 'error') {
            stop()
            handlers.onLost?.('unavailable')
          }
        }
      }
      ws.onerror = null
      ws.onclose = () => {
        if (stopped) return
        stop()
        handlers.onLost?.('unavailable')
      }

      mic.onSamples((samples) => {
        if (stopped || ws.readyState !== OPEN) return
        for (const frame of encode(samples)) {
          if (ready) sendAudio(frame)
          else if (held.push(frame) > MAX_HELD_FRAMES) held.shift()
        }
      })

      return { stop }
    },

    speak(text: string): Speaking {
      const out = theSpeaker()
      const playing = new Set<{ stop(): void }>()
      let socket: SocketLike | null = null
      let settled = false
      let watchdog: ReturnType<typeof setTimeout> | null = null
      let finish: () => void = () => {}
      let fail: (e: unknown) => void = () => {}
      const done = new Promise<void>((resolve, reject) => {
        finish = resolve
        fail = reject
      })

      /** Closes the socket and silences everything scheduled. */
      const teardown = () => {
        if (watchdog) clearTimeout(watchdog)
        const ws = socket
        socket = null
        if (ws) {
          ws.onmessage = ws.onerror = ws.onclose = null
          ws.close()
        }
        for (const p of [...playing]) {
          try {
            p.stop()
          } catch {
            // Already over.
          }
        }
        playing.clear()
      }
      /** Settles once: stopped, finished, or failed; every way out tears down. */
      const end = (error?: VoiceError) => {
        if (settled) return
        settled = true
        teardown()
        if (error) fail(error)
        else finish()
      }

      void (async () => {
        try {
          await out.resume()
          const pass = await deps.getPass()
          if (settled) return
          const ws = openSocket(withToken(pass.ttsUrl, pass))
          socket = ws
          let playAt = 0
          let ended = false
          let heard = false
          watchdog = setTimeout(() => !heard && end(new VoiceError('unavailable')), firstAudioTimeoutMs)
          const finished = () => {
            ended = true
            if (!heard) end(new VoiceError('unavailable'))
            else if (playing.size === 0) end()
          }
          ws.onopen = () => {
            ws.send(JSON.stringify({ type: 'setup', model_name: 'default', voice_id: pass.voiceId, output_format: 'pcm' }))
            ws.send(JSON.stringify({ type: 'text', text: spokenPart(text) }))
            ws.send(JSON.stringify({ type: 'end_of_stream' }))
          }
          ws.onmessage = (event) => {
            const message = parse(event.data)
            if (!message || settled) return
            if (message.type === 'audio' && typeof message.audio === 'string') {
              const samples = base64ToFloat(message.audio)
              if (samples.length === 0) return
              heard = true
              playAt = Math.max(playAt, out.now() + 0.05)
              const handle = out.play(samples, TTS_RATE, playAt, () => {
                playing.delete(handle)
                if (ended && playing.size === 0) end()
              })
              playing.add(handle)
              playAt += handle.duration
            } else if (message.type === 'end_of_stream') {
              finished()
            } else if (message.type === 'error') {
              end(new VoiceError('unavailable'))
            }
          }
          ws.onerror = () => end(new VoiceError('unavailable'))
          ws.onclose = finished
        } catch (e) {
          end(e instanceof VoiceError ? e : new VoiceError('unavailable'))
        }
      })()

      return { done, stop: () => end() }
    },
  }
}

/** Collects the mic's samples on the audio thread and posts them in ~20 ms batches. */
const WORKLET = `
class MicTap extends AudioWorkletProcessor {
  constructor() { super(); this.chunks = []; this.size = 0 }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (ch) {
      this.chunks.push(new Float32Array(ch)); this.size += ch.length
      if (this.size >= 1024) {
        const out = new Float32Array(this.size); let o = 0
        for (const c of this.chunks) { out.set(c, o); o += c.length }
        this.port.postMessage(out, [out.buffer]); this.chunks = []; this.size = 0
      }
    }
    return true
  }
}
registerProcessor('mic-tap', MicTap)
`

/** The browser's mic through an AudioWorklet. */
async function browserMic(): Promise<Mic> {
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  } catch {
    throw new VoiceError('no_mic')
  }
  const context = new AudioContext()
  const workletUrl = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
  const close = () => {
    stream.getTracks().forEach((t) => t.stop())
    void context.close().catch(() => {})
    URL.revokeObjectURL(workletUrl)
  }
  try {
    await context.audioWorklet.addModule(workletUrl)
    await context.resume()
  } catch {
    close()
    throw new VoiceError('unavailable')
  }
  const tap = new AudioWorkletNode(context, 'mic-tap')
  context.createMediaStreamSource(stream).connect(tap)
  return {
    sampleRate: context.sampleRate,
    onSamples: (listener) => {
      tap.port.onmessage = (event: MessageEvent<Float32Array>) => listener(event.data)
    },
    close,
  }
}

/** The browser's speaker: one AudioContext for the page. */
function browserSpeaker(): Speaker {
  const ctx = new AudioContext()
  return {
    resume: () => ctx.resume(),
    now: () => ctx.currentTime,
    play(samples, rate, at, onEnded) {
      const buffer = ctx.createBuffer(1, samples.length, rate)
      buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0)
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.connect(ctx.destination)
      source.onended = onEnded
      source.start(at)
      return { duration: buffer.duration, stop: () => source.stop() }
    },
  }
}
