import { describe, expect, it } from 'vitest'
import { base64ToFloat, createFramer, createMicEncoder, createResampler, pcm16ToBase64, STT_FRAME, toPcm16 } from '../pcm.ts'

const ramp = (n: number, from = 0) => Float32Array.from({ length: n }, (_, i) => (from + i) / 1000)
const join = (parts: Float32Array[]) => Float32Array.from(parts.flatMap((p) => [...p]))
const round = (a: Float32Array) => [...a].map((x) => Math.round(x * 1e6) / 1e6)

describe('resampling the mic', () => {
  it('48 kHz to 24 kHz keeps every other sample', () => {
    expect(round(createResampler(48_000, 24_000)(ramp(8)))).toEqual(round(Float32Array.from([0, 2, 4, 6].map((x) => x / 1000))))
  })

  it('the same rate passes samples through unchanged', () => {
    expect(round(createResampler(24_000, 24_000)(ramp(5)))).toEqual(round(ramp(5)))
  })

  it('44.1 kHz in chunks gives the same samples as one long chunk, with no gap or repeat at the seams', () => {
    const whole = createResampler(44_100, 24_000)(ramp(1000))
    const chunked = createResampler(44_100, 24_000)
    const parts = [ramp(128), ramp(300, 128), ramp(1, 428), ramp(571, 429)].map((p) => chunked(p))
    expect(round(join(parts))).toEqual(round(whole))
  })

  it('a second of mic audio at 44.1 kHz becomes a second at 24 kHz', () => {
    const resample = createResampler(44_100, 24_000)
    let total = 0
    for (let i = 0; i < 100; i++) total += resample(new Float32Array(441)).length
    expect(Math.abs(total - 24_000)).toBeLessThanOrEqual(1)
  })

  it('an empty chunk gives nothing and loses no place', () => {
    const resample = createResampler(48_000, 24_000)
    expect([resample(new Float32Array(0)).length, round(resample(ramp(4)))]).toEqual([0, [0, 0.002]])
  })
})

describe('80 ms frames', () => {
  it('cuts the stream into frames of exactly the size and keeps the rest for the next chunk', () => {
    const frame = createFramer(4)
    expect([frame(ramp(6)).map(round), frame(ramp(3, 6)).map(round), frame(ramp(1, 9)).map(round)]).toEqual([
      [round(ramp(4))],
      [round(ramp(4, 4))],
      [],
    ])
  })

  it('a second at 48 kHz becomes twelve full frames of 1920 samples for speech to text, the last 40 ms waiting', () => {
    const encode = createMicEncoder(48_000)
    const frames = Array.from({ length: 50 }, () => encode(new Float32Array(960))).flat()
    const sizes = frames.map((f) => base64ToFloat(f).length)
    expect({ count: frames.length, allFull: sizes.every((s) => s === STT_FRAME) }).toEqual({ count: 12, allFull: true })
  })
})

describe('16-bit PCM', () => {
  it('clips anything louder than full scale', () => {
    expect([...toPcm16(Float32Array.from([-2, -1, 0, 0.5, 1, 3]))]).toEqual([-32768, -32768, 0, 16384, 32767, 32767])
  })

  it('travels as little-endian base64 and comes back the same', () => {
    const pcm = Int16Array.from([0, 1, -1, 32767, -32768, 258])
    expect({ bytes: pcm16ToBase64(Int16Array.from([258])), back: [...base64ToFloat(pcm16ToBase64(pcm))].map((x) => Math.round(x * 32768)) }).toEqual({
      bytes: btoa(String.fromCharCode(0x02, 0x01)),
      back: [0, 1, -1, 32767, -32768, 258],
    })
  })

  it('an odd last byte from speech is dropped, not read as a sample', () => {
    expect(base64ToFloat(btoa(String.fromCharCode(0, 0x40, 7))).length).toBe(1)
  })
})
