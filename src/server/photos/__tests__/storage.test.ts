import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PHOTO_BUCKET } from '../../../domain/photos/index.ts'
import { createServiceClient } from '../../supabase/index.ts'
import { storagePhotos } from '../index.ts'

// Runs against the local Supabase (npm run db:reset): the guest-photos bucket
// and its row-level security, through the real storage adapter.

try {
  process.loadEnvFile()
} catch {
  // No .env: use the real environment.
}

const ANNA = 'rsv-3eeb36b503f1'
const CAMILLE = 'rsv-02979f46a940'
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46])

const db = createServiceClient()
const photos = storagePhotos(db)
const saved: string[] = []

/** A browser signed in as the guest of `reservationId`, as the guest app is. */
async function guestBrowser(reservationId: string): Promise<SupabaseClient> {
  const browser = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await browser.auth.signInAnonymously()
  if (error || !data.session) throw new Error(`anonymous sign-in failed: ${error?.message}`)
  await db.auth.admin.updateUserById(data.session.user.id, { app_metadata: { role: 'guest', reservation_id: reservationId } })
  await browser.auth.refreshSession()
  return browser
}

let anna: SupabaseClient
let camille: SupabaseClient

beforeAll(async () => {
  anna = await guestBrowser(ANNA)
  camille = await guestBrowser(CAMILLE)
})

afterAll(async () => {
  if (saved.length) await db.storage.from(PHOTO_BUCKET).remove(saved)
})

async function annaSaves() {
  const result = await photos.save(ANNA, JPEG)
  if (!result.ok) throw new Error(result.reason)
  saved.push(result.path)
  return result.path
}

describe('guest photos in storage', () => {
  it('a saved photo loads back as it was, from the guest’s folder', async () => {
    const path = await annaSaves()
    expect({ folder: path.split('/')[0], loaded: await photos.load(path) }).toEqual({ folder: ANNA, loaded: { type: 'image/jpeg', bytes: JPEG } })
  })

  it('a guest gets a link to their own photo, never to another guest’s', async () => {
    const path = await annaSaves()
    const own = await anna.storage.from(PHOTO_BUCKET).createSignedUrl(path, 60)
    const other = await camille.storage.from(PHOTO_BUCKET).createSignedUrl(path, 60)
    expect({ own: !!own.data?.signedUrl, other: !!other.data?.signedUrl }).toEqual({ own: true, other: false })
  })

  it('a guest cannot write to the bucket themselves, even in their own folder', async () => {
    const { error } = await anna.storage.from(PHOTO_BUCKET).upload(`${ANNA}/0f8b9a52-6d1e-4c3a-9b7e-2a4c6d8e0f99.jpg`, JPEG, { contentType: 'image/jpeg' })
    expect(error).not.toBeNull()
  })

  it('a photo that is not there loads as nothing', async () => {
    expect(await photos.load(`${ANNA}/0f8b9a52-6d1e-4c3a-9b7e-2a4c6d8e0f00.jpg`)).toBeNull()
  })
})
