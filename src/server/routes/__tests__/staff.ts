// Signing a seeded colleague in for route tests, against the local Supabase.
import { createClient } from '@supabase/supabase-js'
import { systemClock } from '../../clock/index.ts'
import { createPg } from '../../postgres/index.ts'
import { createSecondFactor, fakeCodes } from '../../second-factor/index.ts'

/** The seeded colleagues' password: local demo accounts only, see supabase/seed_app.sql. */
export const DEMO_PASSWORD = 'menagerio-demo'

/** The claims of a token Supabase just handed us. Not verified: only for reading our own fresh token. */
const claimsOf = (token: string) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as Record<string, unknown>

/**
 * A colleague's access token with their role, whatever the local database's
 * 2FA setting is. A dev server with STAFF_2FA=on leaves it on, and then a fresh
 * sign-in only says the code is still to come: the session passes its second
 * factor the way the Demo button does (skipForDemo), and the refreshed token
 * carries the role.
 */
export async function staffToken(email: string, password = DEMO_PASSWORD): Promise<string> {
  const browser = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await browser.auth.signInWithPassword({ email, password })
  if (error || !data.session) throw new Error(`sign-in as ${email} failed: ${error?.message}`)

  const pg = createPg()
  try {
    const secondFactor = createSecondFactor({ pg, codes: fakeCodes(), clock: systemClock, required: null, readClaims: async (t) => claimsOf(t), demoSignIn: true })
    const pending = await secondFactor.pendingFor(data.session.access_token)
    if (!pending) return data.session.access_token
    const skipped = await secondFactor.skipForDemo(pending)
    if (!skipped.ok) throw new Error(`the second factor for ${email} could not be passed: ${skipped.reason}`)
  } finally {
    await pg.end()
  }
  const refreshed = await browser.auth.refreshSession()
  if (refreshed.error || !refreshed.data.session) throw new Error(`refreshing ${email}'s session failed: ${refreshed.error?.message}`)
  return refreshed.data.session.access_token
}
