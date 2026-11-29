import { describe, expect, it } from 'vitest'
import { checkPhoto, fitWithin, MAX_PHOTO_BYTES, photoPath, photoPathFor, reservationOfPhoto, typeOfPhoto } from '../index.ts'

const ANNA = 'rsv-3eeb36b503f1'
const ID = '0f8b9a52-6d1e-4c3a-9b7e-2a4c6d8e0f12'

const bytes = (...head: number[]) => new Uint8Array([...head, 0, 0, 0, 0])
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0)
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
const WEBP = bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50)

describe('checkPhoto', () => {
  it.each([
    ['a JPEG', JPEG, { ok: true, type: 'image/jpeg' }],
    ['a PNG', PNG, { ok: true, type: 'image/png' }],
    ['a WebP', WEBP, { ok: true, type: 'image/webp' }],
    ['nothing', new Uint8Array(), { ok: false, reason: 'empty' }],
    ['a PDF sent as a photo', bytes(0x25, 0x50, 0x44, 0x46), { ok: false, reason: 'not_an_image' }],
    ['a RIFF file that is not WebP (a WAV)', bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45), { ok: false, reason: 'not_an_image' }],
    ['an HTML page', new TextEncoder().encode('<html><script>alert(1)</script>'), { ok: false, reason: 'not_an_image' }],
  ])('%s', (_, input, expected) => {
    expect(checkPhoto(input)).toEqual(expected)
  })

  it('refuses a photo larger than the limit, and takes one exactly at it', () => {
    const at = new Uint8Array(MAX_PHOTO_BYTES)
    at.set(JPEG)
    const over = new Uint8Array(MAX_PHOTO_BYTES + 1)
    over.set(JPEG)
    expect([checkPhoto(at).ok, checkPhoto(over)]).toEqual([true, { ok: false, reason: 'too_large' }])
  })
})

describe('photo paths', () => {
  it('stores a photo in its reservation’s folder, and reads both back from the path', () => {
    const path = photoPathFor(ANNA, ID, 'image/webp')
    expect({ path, valid: photoPath.safeParse(path).success, reservation: reservationOfPhoto(path), type: typeOfPhoto(path) }).toEqual({
      path: `${ANNA}/${ID}.webp`,
      valid: true,
      reservation: ANNA,
      type: 'image/webp',
    })
  })

  it.each([
    ['a path that climbs out of the folder', `${ANNA}/../rsv-02979f46a940/${ID}.jpg`],
    ['a nested folder', `${ANNA}/x/${ID}.jpg`],
    ['a name that is not a uuid', `${ANNA}/photo.jpg`],
    ['no reservation folder', `${ID}.jpg`],
    ['another file type', `${ANNA}/${ID}.svg`],
  ])('refuses %s', (_, path) => {
    expect(photoPath.safeParse(path).success).toBe(false)
  })
})

describe('fitWithin', () => {
  it.each([
    ['a landscape photo is scaled to the longer side', [4032, 3024], { width: 1600, height: 1200 }],
    ['a portrait photo is scaled to the longer side', [3024, 4032], { width: 1200, height: 1600 }],
    ['a small photo stays as it is', [800, 600], { width: 800, height: 600 }],
    ['a very thin photo keeps at least a pixel', [10000, 2], { width: 1600, height: 1 }],
  ])('%s', (_, [w, h], expected) => {
    expect(fitWithin(w, h, 1600)).toEqual(expected)
  })
})
