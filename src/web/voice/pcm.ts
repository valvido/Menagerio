// Audio framing for Gradium. Pure: no browser audio, no sockets.
//
// Speech to text takes `input_format: "pcm"`: 24 kHz, 16-bit signed
// little-endian mono, best in 1920-sample (80 ms) chunks, base64 in JSON.
// The mic runs at whatever rate the device has (44.1 or 48 kHz mostly), so
// its samples are resampled to 24 kHz and cut into 80 ms frames here.
// Text to speech answers with `output_format: "pcm"`: 48 kHz, 16-bit mono,
// 3840-sample (80 ms) chunks.

/** Speech to text input: 24 kHz. */
export const STT_RATE = 24_000
/** 80 ms at 24 kHz. */
export const STT_FRAME = 1920
/** Text to speech output: 48 kHz. */
export const TTS_RATE = 48_000

/**
 * A streaming resampler (linear interpolation). Feed it the mic's chunks in
 * order; it keeps its place between chunks, so the output has no gaps or
 * repeats at the seams and comes out at `toRate` on average.
 */
export function createResampler(fromRate: number, toRate: number): (input: Float32Array) => Float32Array {
  const step = fromRate / toRate
  // Where the next output sample sits, in input samples from the start of the next chunk.
  // Between -1 and 0 it lies between the last sample of the previous chunk and the first of this one.
  let at = 0
  let previous = 0
  return (input) => {
    const n = input.length
    if (n === 0) return new Float32Array(0)
    const out: number[] = []
    while (at <= n - 1) {
      const i = Math.floor(at)
      const frac = at - i
      const a = i < 0 ? previous : input[i]
      const b = frac === 0 ? a : input[i + 1]
      out.push(a + (b - a) * frac)
      at += step
    }
    at -= n
    previous = input[n - 1]
    return Float32Array.from(out)
  }
}

/** Float samples (-1..1) to 16-bit signed integers, clipping anything louder. */
export function toPcm16(samples: Float32Array): Int16Array {
  const pcm = new Int16Array(samples.length)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    pcm[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767)
  }
  return pcm
}

/** Cuts a stream of samples into frames of exactly `size` samples; the rest waits for the next chunk. */
export function createFramer(size: number): (samples: Float32Array) => Float32Array[] {
  let buffer = new Float32Array(0)
  return (samples) => {
    const joined = new Float32Array(buffer.length + samples.length)
    joined.set(buffer)
    joined.set(samples, buffer.length)
    const frames: Float32Array[] = []
    let offset = 0
    for (; offset + size <= joined.length; offset += size) frames.push(joined.slice(offset, offset + size))
    buffer = joined.slice(offset)
    return frames
  }
}

/** 16-bit samples as little-endian bytes, base64. */
export function pcm16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.length * 2)
  const view = new DataView(bytes.buffer)
  pcm.forEach((s, i) => view.setInt16(i * 2, s, true))
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

/** Base64 little-endian 16-bit PCM (Gradium's speech) to float samples. An odd last byte is dropped. */
export function base64ToFloat(base64: string): Float32Array {
  const binary = atob(base64)
  const count = Math.floor(binary.length / 2)
  const out = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    let s = binary.charCodeAt(2 * i) | (binary.charCodeAt(2 * i + 1) << 8)
    if (s >= 0x8000) s -= 0x10000
    out[i] = s / 32768
  }
  return out
}

/**
 * The mic's samples, at its own rate, to the `audio` payloads speech to text
 * wants: 24 kHz, 80 ms frames, 16-bit, base64. Feed chunks in order.
 */
export function createMicEncoder(micRate: number): (samples: Float32Array) => string[] {
  const resample = createResampler(micRate, STT_RATE)
  const frame = createFramer(STT_FRAME)
  return (samples) => frame(resample(samples)).map((f) => pcm16ToBase64(toPcm16(f)))
}
