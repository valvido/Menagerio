import { createClient } from '@supabase/supabase-js'
import { Hono } from 'hono'
import { beforeAll, describe, expect, it } from 'vitest'
import { fixedClock } from '../../clock/index.ts'
import { createSessions } from '../../sessions/index.ts'
import { createStay, type GuestStay } from '../../stay/index.ts'
import { createServiceClient } from '../../supabase/index.ts'
import { stayRoutes } from '../stay.ts'

// Runs against the local Supabase with Arbio's data loaded (npm run db:reset).

try {
  process.loadEnvFile()
} catch {
  // No .env: use the real environment.
}

const browserClient = () =>
  createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

const db = createServiceClient()
const clock = fixedClock('2026-11-28T23:47:00+01:00') // Daniel at the apartment door (S02)
const app = new Hono().route('/', stayRoutes({ db, stay: createStay({ db, clock }) }))

const get = (token: string | null) => app.request('/stay', { headers: token ? { authorization: `Bearer ${token}` } : {} })

let guestToken: string
let staffToken: string
let cancelledGuestToken: string

beforeAll(async () => {
  // One anonymous session for the whole file: Supabase allows few per hour per address.
  const browser = browserClient()
  const { data, error } = await browser.auth.signInAnonymously()
  if (error || !data.session) throw new Error(`anonymous sign-in failed: ${error?.message}`)
  const signedIn = await createSessions({ db, clock }).signInGuest({
    accessToken: data.session.access_token,
    bookingCode: '5173388875',
    lastName: 'Okafor',
  })
  if (!signedIn.ok) throw new Error(`guest sign-in failed: ${signedIn.reason}`)
  const refreshed = await browser.auth.refreshSession()
  guestToken = refreshed.data.session!.access_token

  // A guest who signed in before their booking was cancelled: the session still says guest.
  const cancelled = browserClient()
  const anon = await cancelled.auth.signInAnonymously()
  if (anon.error || !anon.data.session) throw new Error(`anonymous sign-in failed: ${anon.error?.message}`)
  await db.auth.admin.updateUserById(anon.data.session.user.id, {
    app_metadata: { role: 'guest', reservation_id: 'rsv-3ec744b23bfc' }, // cancelled
  })
  cancelledGuestToken = (await cancelled.auth.refreshSession()).data.session!.access_token

  const staff = await browserClient().auth.signInWithPassword({ email: 'aylin.demir@arbio.example', password: 'menagerio-demo' })
  if (staff.error) throw new Error(`staff sign-in failed: ${staff.error.message}`)
  staffToken = staff.data.session.access_token
})

describe('GET /stay', () => {
  it('a signed-in guest gets their own stay, with codes, and nothing internal', async () => {
    const res = await get(guestToken)
    const body = (await res.json()) as GuestStay
    expect({
      status: res.status,
      reservation: body.reservationId,
      apartment: body.apartment.name,
      codes: body.checkInSteps.map((s) => s.code),
    }).toEqual({ status: 200, reservation: 'rsv-198d6c3f0eda', apartment: 'Lindenhof Studio 11', codes: ['833445', '833445', '833445'] })
    const json = JSON.stringify(body)
    for (const secret of ['2580', 'Backup', 'HV Brandl', 'Grundbesitz', 'operationalInfo', 'dokafor']) expect(json).not.toContain(secret)
  })

  it('a guest whose booking was cancelled after signing in gets nothing of the stay, no codes, address or wifi', async () => {
    const res = await get(cancelledGuestToken)
    expect({ status: res.status, body: await res.json() }).toEqual({ status: 401, body: { error: 'stay_ended' } })
  })

  it.each([
    ['without a token', () => null],
    ['with a made-up token', () => 'not-a-token'],
    ['for a colleague, who reads Arbio’s tables directly', () => staffToken],
  ])('is refused %s', async (_, token) => {
    expect((await get(token())).status).toBe(401)
  })
})
