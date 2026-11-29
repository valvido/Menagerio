// One browser's end of a direct call: the mic, the connection to the other
// browser (WebRTC), and the room on Supabase Realtime where the two exchange
// what they need to connect. protocolStep decides; this carries it out.
import { supabase } from '../../session'
import { initialProtocol, protocolStep, type ProtocolAction, type ProtocolInput, type Signal } from '../protocol.ts'
import type { Line, LineOptions, LineState } from '../types.ts'

/** How long a dropped connection may try to come back by itself before a new one is made. */
const RECOVER_MS = 5000

export function openLine({ room, role, iceServers, onState, onMode }: LineOptions): Line {
  let protocol = initialProtocol(role)
  let state: LineState = 'waiting'
  let pc: RTCPeerConnection | null = null
  let muted = false
  let closed = false
  let recover: ReturnType<typeof setTimeout> | null = null
  const setState = (next: LineState) => {
    if (closed || next === state) return
    state = next
    onState(next)
  }

  // The other side's voice plays here; its level drives the orb or the avatar ring.
  const audio = new Audio()
  audio.autoplay = true
  let analyser: AnalyserNode | null = null
  let context: AudioContext | null = null
  const samples = new Uint8Array(512)

  // Echo cancellation keeps the other side's voice, coming out of the speaker, off this mic.
  const mic = navigator.mediaDevices
    .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    .then(
      (stream) => {
        if (closed) stream.getTracks().forEach((t) => t.stop())
        stream.getAudioTracks().forEach((t) => (t.enabled = !muted))
        return stream
      },
      () => {
        setState('no_mic')
        return null
      },
    )

  const channel = supabase.channel(`line:${room}`, { config: { broadcast: { self: false } } })
  const send = (signal: Signal) => void channel.send({ type: 'broadcast', event: 'signal', payload: signal })

  // Actions run one after another: an answer is set before the ice that follows it.
  let queue: Promise<unknown> = Promise.resolve()
  const run = (input: ProtocolInput) => {
    if (closed) return
    const step = protocolStep(protocol, input, () => crypto.randomUUID())
    protocol = step.state
    for (const action of step.actions) queue = queue.then(() => act(action)).catch(() => run({ type: 'failed' }))
  }

  function connection(session: string, stream: MediaStream | null) {
    pc?.close()
    if (recover) clearTimeout(recover)
    const peer = new RTCPeerConnection({ iceServers })
    pc = peer
    setState('connecting')
    stream?.getTracks().forEach((t) => peer.addTrack(t, stream))
    // Only the guest's or the colleague's voice: no video.
    if (!stream) peer.addTransceiver('audio', { direction: 'recvonly' })
    peer.onicecandidate = (e) => e.candidate && send({ from: role, type: 'ice', session, candidate: e.candidate.toJSON() })
    peer.ontrack = (e) => {
      const remote = e.streams[0] ?? new MediaStream([e.track])
      audio.srcObject = remote
      void audio.play().catch(() => {})
      try {
        context ??= new AudioContext()
        analyser = context.createAnalyser()
        analyser.fftSize = 512
        context.createMediaStreamSource(remote).connect(analyser)
      } catch {
        analyser = null
      }
    }
    peer.onconnectionstatechange = () => {
      if (pc !== peer) return
      if (peer.connectionState === 'connected') {
        if (recover) clearTimeout(recover)
        setState('connected')
      } else if (peer.connectionState === 'failed') {
        run({ type: 'failed' })
      } else if (peer.connectionState === 'disconnected') {
        setState('connecting')
        recover = setTimeout(() => pc === peer && peer.connectionState !== 'connected' && run({ type: 'failed' }), RECOVER_MS)
      }
    }
    return peer
  }

  async function act(action: ProtocolAction) {
    switch (action.do) {
      case 'send':
        return send(action.signal)
      case 'offer': {
        const peer = connection(action.session, await mic)
        await peer.setLocalDescription(await peer.createOffer())
        return send({ from: role, type: 'offer', session: action.session, sdp: peer.localDescription!.sdp })
      }
      case 'accept': {
        const peer = connection(action.session, null)
        await peer.setRemoteDescription({ type: 'offer', sdp: action.sdp })
        const stream = await mic
        // The offer already asks for audio both ways: send this mic on that line.
        const track = stream?.getAudioTracks()[0]
        const transceiver = peer.getTransceivers().find((t) => t.receiver.track.kind === 'audio')
        if (track && transceiver && stream) {
          transceiver.direction = 'sendrecv'
          await transceiver.sender.replaceTrack(track)
          transceiver.sender.setStreams?.(stream)
        }
        await peer.setLocalDescription(await peer.createAnswer())
        return send({ from: role, type: 'answer', session: action.session, sdp: peer.localDescription!.sdp })
      }
      case 'answered':
        return pc?.setRemoteDescription({ type: 'answer', sdp: action.sdp })
      case 'ice':
        // A candidate the connection does not take (it moved on) is harmless.
        return pc?.addIceCandidate(action.candidate as RTCIceCandidateInit).catch(() => {})
      case 'hangUp':
        pc?.close()
        pc = null
        audio.srcObject = null
        return setState('waiting')
      case 'mode':
        return onMode?.(action.mode)
    }
  }

  channel.on('broadcast', { event: 'signal' }, ({ payload }) => run({ type: 'heard', signal: payload as Signal }))
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') run({ type: 'joined' })
  })

  return {
    setMuted(next) {
      muted = next
      void mic.then((stream) => stream?.getAudioTracks().forEach((t) => (t.enabled = !next)))
    },
    level() {
      if (!analyser || state !== 'connected') return 0
      analyser.getByteTimeDomainData(samples)
      let sum = 0
      for (const v of samples) sum += ((v - 128) / 128) ** 2
      return Math.min(1, Math.sqrt(sum / samples.length) * 4)
    },
    sendMode(mode) {
      send({ from: role, type: 'mode', mode })
    },
    close() {
      if (closed) return
      send({ from: role, type: 'bye' })
      closed = true
      if (recover) clearTimeout(recover)
      pc?.close()
      pc = null
      audio.srcObject = null
      void mic.then((stream) => stream?.getTracks().forEach((t) => t.stop()))
      void context?.close().catch(() => {})
      void supabase.removeChannel(channel)
    },
  }
}
