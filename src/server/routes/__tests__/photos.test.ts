import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { Actor } from '../../../domain/events'
import { MAX_PHOTO_BYTES } from '../../../domain/photos/index.ts'
import { memoryPhotos } from '../../photos/index.ts'
import { photoRoutes } from '../photos.ts'

const ID = '0f8b9a52-6d1e-4c3a-9b7e-2a4c6d8e0f12'
const ACTORS: Record<string, Actor> = {
  guest: { kind: 'guest', reservationId: 'rsv-3eeb36b503f1' },
  staff: { kind: 'colleague', personId: 'p-1', teamId: 't-1', role: 'admin' },
}
const sessions = { actorFor: async (token: string) => ACTORS[token] ?? null }

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])

async function upload(token: string | null, body: Uint8Array) {
  const photos = memoryPhotos(() => ID)
  const app = new Hono().route('/', photoRoutes({ sessions, photos }))
  const res = await app.request('/photos', {
    method: 'POST',
    headers: { 'content-type': 'image/jpeg', 'content-length': String(body.length), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body,
  })
  const json = (await res.json()) as { path?: string }
  return { status: res.status, body: json, stored: json.path ? (await photos.load(json.path)) !== null : false }
}

describe('POST /photos', () => {
  it('stores a guest’s photo in their reservation’s folder', async () => {
    expect(await upload('guest', JPEG)).toEqual({ status: 201, body: { path: `rsv-3eeb36b503f1/${ID}.jpg` }, stored: true })
  })

  it.each([
    ['no token', null, JPEG, 401, 'invalid_session'],
    ['an unknown token', 'forged', JPEG, 401, 'invalid_session'],
    ['a colleague: only guests attach photos', 'staff', JPEG, 403, 'forbidden'],
    ['a file that only claims to be a JPEG', 'guest', new TextEncoder().encode('<svg onload=alert(1)>'), 415, 'not_an_image'],
    ['nothing', 'guest', new Uint8Array(), 400, 'empty'],
    ['a photo over the limit', 'guest', new Uint8Array(MAX_PHOTO_BYTES + 1).fill(0xff), 413, 'too_large'],
  ])('refuses %s, storing nothing', async (_, token, body, status, error) => {
    expect(await upload(token, body)).toEqual({ status, body: { error }, stored: false })
  })
})
