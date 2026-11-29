// The real voice adapter: the mic and the speaker, talking to Gradium's
// WebSockets straight from the browser with single-use passes from our
// server (GET /api/voice-token). The API key never reaches the browser.
//   Speech to text:  wss://…/speech/asr, setup → ready → audio… / text, step, flushed
// A guest's call keeps one mic open between turns (listen with `warm`), and a
// turn is heard from the moment listen() resolves: what is said while its
// socket opens is held and sent once Gradium is ready.
//   Text to speech:  wss://…/speech/tts, setup → text → end_of_stream / audio… end_of_stream
// Not unit tested (browser audio and sockets); the framing and turn rules it
// uses are, and the live check in the PR ran it against Gradium.
import { createPassKeeper } from '../pass.ts'
import { base64ToFloat, createMicEncoder, TTS_RATE } from '../pcm.ts'
import { spokenPart } from '../spoken.ts'
import { createTurnDetector, type SttMessage } from '../turns.ts'
import { createWarm } from '../warm.ts'
import { VoiceError, type Listening, type ListenHandlers, type ListenOptions, type Speaking, type Voice, type VoicePass } from '../types.ts'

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

/** Frames (80 ms each) the guest says before Gradium is ready are held, up to about 12 s: the whole time a connection may take. */
const MAX_HELD_FRAMES = 150
/** A Gradium socket that has not opened by then counts as unavailable, so the mic is never left open on a hung connection. */
const CONNECT_TIMEOUT_MS = 10_000
/** A reply with no audio this long after its socket opened is given up. */
const FIRST_AUDIO_TIMEOUT_MS = 5_000
/** After the guest taps "done", the turn closes with what was heard by then even if Gradium never answers the flush. */
const FINISH_TIMEOUT_MS = 2_500
/** One frame of the mic's audio, as sent to Gradium. */
const FRAME_MS = 80
/** A speaker the browser keeps suspended (no tap yet) is given up rather than waited on forever. */
const RESUME_TIMEOUT_MS = 1_500

type Deps = {
  /** A fresh pass for one socket; throws VoiceError. */
  getPass: () => Promise<VoicePass>
  /** The language the guest speaks, if known: en, de, fr, es, pt. Default: Gradium detects it. */
  language?: string
}

const openSocket = (pass: VoicePass, url: string) => {
  const u = new URL(url)
  u.searchParams.set('token', pass.token)
  return new WebSocket(u)
}

function rmsOf(samples: Float32Array): number {
  if (samples.length === 0) return 0
  let sum = 0
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i]
  return Math.sqrt(sum / samples.length)
}

export function createGradiumVoice(deps: Deps): Voice {
  // One output context + analyser for the whole page, made on first use (after the guest tapped through to the voice screen).
  let output: AudioContext | null = null
  let outAnalyser: AnalyserNode | null = null
  let outBuf: Float32Array<ArrayBuffer> | null = null
  let activeSources = 0
  let micLevel = 0

  /** An open microphone: its samples go to whoever listens now (`onSamples`), or nowhere. */
  type Mic = { stream: MediaStream; context: AudioContext; onSamples: ((samples: Float32Array) => void) | null }
  const closeMic = (mic: Mic) => {
    mic.onSamples = null
    mic.stream.getTracks().forEach((t) => t.stop())
    void mic.context.close().catch(() => {})
  }
  /** Asks for the microphone and taps its samples. Throws VoiceError: no_mic when refused, unavailable when the tap can't start. */
  const openMic = async (): Promise<Mic> => {
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    } catch {
      throw new VoiceError('no_mic')
    }
    const mic: Mic = { stream, context: new AudioContext(), onSamples: null }
    const workletUrl = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
    try {
      await mic.context.audioWorklet.addModule(workletUrl)
      await mic.context.resume()
      const tap = new AudioWorkletNode(mic.context, 'mic-tap')
      tap.port.onmessage = (event: MessageEvent<Float32Array>) => mic.onSamples?.(event.data)
      mic.context.createMediaStreamSource(stream).connect(tap)
    } catch {
      closeMic(mic)
      throw new VoiceError('unavailable')
    } finally {
      URL.revokeObjectURL(workletUrl)
    }
    return mic
  }
  // The mic kept open between the guest's turns (listen with `warm`), so a turn starts at once. rest() closes it,
  // also one that is still opening (the guest left while the browser asked for the microphone).
  const warmMic = createWarm<Mic>({
    open: openMic,
    close: closeMic,
    alive: (mic) => mic.context.state !== 'closed' && mic.stream.getTracks().every((t) => t.readyState === 'live'),
  })
  const sharedMic = async (): Promise<Mic> => {
    const mic = await warmMic.take()
    await mic.context.resume().catch(() => {})
    return mic
  }

  const speaker = () => {
    if (!output) {
      output = new AudioContext()
      outAnalyser = output.createAnalyser()
      outAnalyser.fftSize = 256
      outAnalyser.smoothingTimeConstant = 0.78
      outAnalyser.connect(output.destination)
      outBuf = new Float32Array(new ArrayBuffer(outAnalyser.fftSize * Float32Array.BYTES_PER_ELEMENT))
    }
    return { ctx: output, sink: outAnalyser ?? output.destination }
  }

  return {
    prepare() {
      void speaker().ctx.resume().catch(() => {})
    },

    level(): number {
      if (activeSources > 0 && outAnalyser && outBuf) {
        outAnalyser.getFloatTimeDomainData(outBuf)
        return Math.min(1, rmsOf(outBuf) * 4.8)
      }
      return micLevel
    },

    rest() {
      warmMic.rest()
    },

    async listen(handlers: ListenHandlers, options: ListenOptions = {}): Promise<Listening> {
      const warm = options.warm ?? false
      const passes = createPassKeeper(deps.getPass)
      // Told before the mic prompt when voice is off. With the mic already open there is no prompt to wait for:
      // the pass is fetched while the guest already speaks.
      if (!(warm && warmMic.current())) await passes.check()
      const mic = warm ? await sharedMic() : await openMic()

      let stopped = false
      let socket: WebSocket | null = null
      // Gradium said `ready`: audio flows. Until then the guest's words are held, not lost.
      let ready = false
      const held: string[] = []
      // Frames sent and steps answered: the difference is how far Gradium is behind (held audio goes out in one go).
      let framesSent = 0
      let stepsSeen = 0
      // The guest tapped "done": resolved with the turn once Gradium flushed it.
      let finishing: ((text: string) => void) | null = null
      // They tapped before Gradium was ready: the flush is asked for as soon as it is.
      let finishAsked = false
      let finishTimer: ReturnType<typeof setTimeout> | undefined
      const turns = createTurnDetector({ manual: options.manual ?? false })
      const encode = createMicEncoder(mic.context.sampleRate)
      const send = (message: object) => {
        if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
      }
      const sendAudio = (audio: string) => {
        framesSent++
        send({ type: 'audio', audio })
      }

      const settleFinish = (text: string) => {
        clearTimeout(finishTimer)
        const resolve = finishing
        finishing = null
        resolve?.(text)
      }
      const onSamples = (samples: Float32Array) => {
        if (stopped) return
        const rms = Math.min(1, rmsOf(samples) * 7.5)
        micLevel = micLevel * 0.45 + rms * 0.55
        for (const frame of encode(samples)) {
          if (ready) sendAudio(frame)
          else if (held.push(frame) > MAX_HELD_FRAMES) held.shift()
        }
      }
      const stop = () => {
        if (stopped) return
        stopped = true
        micLevel = 0
        clearTimeout(connectTimer)
        settleFinish('')
        if (mic.onSamples === onSamples) mic.onSamples = null
        // A warm mic stays open for the guest's next turn, until rest().
        if (!warm) closeMic(mic)
        send({ type: 'end_of_stream' })
        socket?.close()
      }

      // Without `warm`, listen() resolves once the socket is open and rejects when it can't be, as before.
      // With it, listen() resolves as soon as the mic is heard, and a failed connection says onLost.
      let opened = false
      let resolveOpen: () => void = () => {}
      let rejectOpen: (e: unknown) => void = () => {}
      const open = new Promise<void>((resolve, reject) => {
        resolveOpen = resolve
        rejectOpen = reject
      })
      open.catch(() => {})
      const lost = (reason: VoiceError['reason']) => {
        if (stopped) return
        stop()
        if (!warm && !opened) rejectOpen(new VoiceError(reason))
        else handlers.onLost?.(reason)
      }

      const act = (actions: ReturnType<typeof turns.feed>) => {
        for (const action of actions) {
          if (action.kind === 'speech') handlers.onSpeech?.()
          else if (action.kind === 'partial') handlers.onPartial(action.text)
          else if (action.kind === 'quiet') handlers.onQuiet?.()
          else if (action.kind === 'flush') send({ type: 'flush', flush_id: action.id })
          else if (action.kind === 'turn') {
            if (finishing) settleFinish(action.text)
            else if (action.text) handlers.onTurn(action.text)
          } else if (action.kind === 'error') {
            lost('unavailable')
          }
        }
      }
      const askFlush = () => {
        // Audio Gradium has not answered yet is not waiting time: the turn is not closed before its words can arrive.
        const behind = Math.max(0, framesSent - stepsSeen)
        clearTimeout(finishTimer)
        finishTimer = setTimeout(() => {
          act(turns.close())
          settleFinish('')
        }, FINISH_TIMEOUT_MS + behind * FRAME_MS)
        act(turns.finish(behind))
      }
      const finish = () =>
        new Promise<string>((resolve) => {
          if (stopped) return resolve('')
          const previous = finishing
          finishing = (text) => {
            previous?.(text)
            resolve(text)
          }
          // Not connected yet: what was said is held; it is sent and flushed once Gradium is ready (or the connection is given up).
          if (ready) askFlush()
          else finishAsked = true
        })

      // From here the guest is heard: what they say while the socket opens is held and sent once it is ready.
      mic.onSamples = onSamples
      const connectTimer = setTimeout(() => lost('unavailable'), CONNECT_TIMEOUT_MS)
      void (async () => {
        let pass: VoicePass
        try {
          pass = await passes.take()
        } catch (e) {
          return lost(e instanceof VoiceError ? e.reason : 'unavailable')
        }
        if (stopped) return
        const ws = openSocket(pass, pass.sttUrl)
        socket = ws
        ws.onopen = () => {
          ws.send(JSON.stringify({ type: 'setup', model_name: 'default', input_format: 'pcm', json_config: { language: deps.language ?? 'any', delay_in_frames: 10 } }))
          opened = true
          resolveOpen()
        }
        ws.onerror = () => lost('unavailable')
        ws.onclose = () => lost('unavailable')
        ws.onmessage = (event) => {
          if (stopped) return
          let message: SttMessage
          try {
            message = JSON.parse(String(event.data)) as SttMessage
          } catch {
            return
          }
          if (message.type === 'ready') {
            clearTimeout(connectTimer)
            ready = true
            held.splice(0).forEach(sendAudio)
            if (finishAsked) {
              finishAsked = false
              askFlush()
            }
            return
          }
          if (message.type === 'step' || message.type === 'vad') stepsSeen++
          act(turns.feed(message))
        }
      })()

      if (!warm) await open
      return { stop, finish }
    },

    speak(text: string): Speaking {
      const { ctx, sink } = speaker()
      const sources = new Set<AudioBufferSourceNode>()
      let socket: WebSocket | null = null
      let stopped = false
      let finish: () => void = () => {}
      let fail: (e: unknown) => void = () => {}
      const done = new Promise<void>((resolve, reject) => {
        finish = resolve
        fail = reject
      })
      let sounded: () => void = () => {}
      const heardFirst = new Promise<void>((resolve) => (sounded = resolve))

      let connectTimer: ReturnType<typeof setTimeout> | undefined
      // Closes the socket and silences what is already scheduled.
      const release = () => {
        clearTimeout(connectTimer)
        socket?.close()
        sources.forEach((s) => {
          try {
            s.stop()
          } catch {
            // Not started yet.
          }
        })
        activeSources = Math.max(0, activeSources - sources.size)
        sources.clear()
      }
      const stop = () => {
        if (stopped) return
        stopped = true
        release()
        finish()
      }
      const broke = () => {
        if (stopped) return
        stopped = true
        release()
        fail(new VoiceError('unavailable'))
      }

      void (async () => {
        try {
          // Without a tap first the browser may keep the speaker suspended: resume() would never settle.
          await Promise.race([ctx.resume(), new Promise((resolve) => setTimeout(resolve, RESUME_TIMEOUT_MS))])
          if (ctx.state !== 'running') throw new VoiceError('unavailable')
          const pass = await deps.getPass()
          if (stopped) return
          const ws = openSocket(pass, pass.ttsUrl)
          socket = ws
          connectTimer = setTimeout(broke, CONNECT_TIMEOUT_MS)
          let playAt = 0
          let ended = false
          let heard = false
          const maybeDone = () => {
            // Over without a sound: Gradium failed quietly, so it is not "spoken".
            if (ended && !heard) return broke()
            if (ended && sources.size === 0 && !stopped) {
              stopped = true
              release()
              finish()
            }
          }
          ws.onopen = () => {
            clearTimeout(connectTimer)
            connectTimer = setTimeout(() => !heard && broke(), FIRST_AUDIO_TIMEOUT_MS)
            ws.send(JSON.stringify({ type: 'setup', model_name: 'default', voice_id: pass.voiceId, output_format: 'pcm' }))
            ws.send(JSON.stringify({ type: 'text', text: spokenPart(text) }))
            ws.send(JSON.stringify({ type: 'end_of_stream' }))
          }
          ws.onmessage = (event) => {
            if (stopped) return
            let message: { type?: string; audio?: unknown }
            try {
              message = JSON.parse(String(event.data)) as typeof message
            } catch {
              return // a broken frame: ignore it
            }
            if (message?.type === 'audio' && typeof message.audio === 'string') {
              const samples = base64ToFloat(message.audio)
              if (samples.length === 0) return
              if (!heard) {
                clearTimeout(connectTimer)
                sounded()
              }
              heard = true
              const buffer = ctx.createBuffer(1, samples.length, TTS_RATE)
              buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0)
              const source = ctx.createBufferSource()
              source.buffer = buffer
              source.connect(sink)
              playAt = Math.max(playAt, ctx.currentTime + 0.05)
              source.start(playAt)
              playAt += buffer.duration
              sources.add(source)
              activeSources += 1
              source.onended = () => {
                if (sources.delete(source)) activeSources = Math.max(0, activeSources - 1)
                maybeDone()
              }
            } else if (message?.type === 'end_of_stream') {
              ended = true
              maybeDone()
            } else if (message?.type === 'error') {
              broke()
            }
          }
          ws.onerror = broke
          ws.onclose = () => {
            ended = true
            maybeDone()
          }
        } catch (e) {
          if (stopped) return
          stopped = true
          release()
          fail(e instanceof VoiceError ? e : new VoiceError('unavailable'))
        }
      })()

      return { heard: heardFirst, done, stop }
    },
  }
}
