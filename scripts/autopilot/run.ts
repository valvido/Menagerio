// The demo autopilot's runner: plays one demo scenario end to end in real
// browser windows, as each person in it. Started by the local server
// (src/server/autopilot, login page → "Play a demo"), or by hand:
//
//   npx tsx scripts/autopilot/run.ts '{"scenario":"S01","watch":"everyone","origin":"http://localhost:5173"}'
//
// Needs the app running with the world player: WORLD=on CLOCK_FIXED_AT=… npm run dev.
// A scenario's events are handled once per database, so a scenario that was
// played before starts from a fresh database (npm run db:reset).
// Prints its progress as `autopilot:{…}` lines (src/domain/autopilot).
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { parseDemoRun, type DemoScenario } from '../../src/domain/autopilot/index.ts'
import { SCENES } from './scenes.ts'
import { report, Stage, waitUntil } from './stage.ts'

try {
  process.loadEnvFile()
} catch {
  // No .env: use the real environment.
}

const PASSWORD = 'menagerio-demo' // local demo accounts only, see supabase/seed_app.sql
const SUPABASE_PROJECT = 'Menagerio' // supabase/config.toml project_id

const args = JSON.parse(process.argv[2] ?? '{}') as { origin?: string }
const run = parseDemoRun(args)
const origin = args.origin ?? 'http://localhost:5173'
if (!run) {
  report({ kind: 'failed', error: 'Unknown scenario or person.' })
  process.exit(2)
}

/** Whether this scenario's events were already handled in this database. */
async function playedBefore(scenario: DemoScenario) {
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } })
  const { count, error } = await db.from('handled_events').select('id', { count: 'exact', head: true }).like('id', `world:${scenario}-%`)
  if (error) throw new Error(`Reading the database failed: ${error.message}. Is Supabase running (npx supabase start)?`)
  return (count ?? 0) > 0
}

/** Marek's access token, once the auth service answers again. */
async function adminToken(): Promise<string> {
  const client = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } })
  let token = ''
  await waitUntil(
    'signing in (try: docker restart supabase_kong_Menagerio)',
    async () => {
      const { data } = await client.auth.signInWithPassword({ email: 'marek.nowak@arbio.example', password: PASSWORD })
      token = data.session?.access_token ?? ''
      return token !== ''
    },
    60_000,
  )
  return token
}

/** A fresh database, the way the demo guide does it: npm run db:reset, then the gateway restarted. */
function resetDatabase() {
  execFileSync('npm', ['run', 'db:reset'], { stdio: ['ignore', 'inherit', 'inherit'] })
  // After a reset the gateway still points at the old auth service: every sign-in fails with 502 until it restarts.
  execFileSync('docker', ['restart', `supabase_kong_${SUPABASE_PROJECT}`], { stdio: ['ignore', 'inherit', 'inherit'] })
}

/** The world player back at Saturday 10:00, nothing played. */
async function resetWorld() {
  const token = await adminToken()
  const res = await fetch(`${origin}/api/world/reset`, { method: 'POST', headers: { authorization: `Bearer ${token}` } })
  if (res.status === 404) throw new Error('The server has no world player: start it with WORLD=on CLOCK_FIXED_AT=2026-11-28T10:00:00+01:00 npm run dev')
  if (!res.ok) throw new Error(`Resetting the world failed: ${res.status} ${await res.text()}`)
}

/**
 * The shared-stack lock: every worktree on this machine uses one local
 * Supabase, so db:reset, e2e and a demo run take turns. Held from the start of
 * the run until the scenario is played (or the run stops). Null outside a git checkout.
 */
function stackLock(): string | null {
  try {
    const common = execFileSync('git', ['rev-parse', '--git-common-dir'], { encoding: 'utf8' }).trim()
    return join(resolve(common), 'menagerio-stack.lock')
  } catch {
    return null
  }
}
const LOCK = stackLock()
let holdingLock = false

async function takeLock() {
  if (!LOCK) return
  let told = false
  for (;;) {
    try {
      mkdirSync(LOCK)
      writeFileSync(join(LOCK, 'owner'), `demo autopilot ${run!.scenario} ${new Date().toString()}\n`)
      holdingLock = true
      return
    } catch {
      if (!told) {
        let owner = 'another session'
        try {
          owner = readFileSync(join(LOCK, 'owner'), 'utf8').trim()
        } catch {
          // The owner file is written just after the folder.
        }
        report({ kind: 'step', who: null, text: `Waiting for the shared database: in use by ${owner}` })
        told = true
      }
      await new Promise((r) => setTimeout(r, 5_000))
    }
  }
}

/** Removes the lock, only if this run took it. */
function releaseLock() {
  if (!holdingLock || !LOCK) return
  holdingLock = false
  rmSync(LOCK, { recursive: true, force: true })
}

const stage = new Stage(run, origin)
let stopping = false
const stop = async () => {
  if (stopping) return
  stopping = true
  releaseLock()
  await stage.close()
  process.exit(0)
}
process.on('SIGTERM', () => void stop())
process.on('SIGINT', () => void stop())

try {
  report({ kind: 'phase', phase: 'preparing' })
  await takeLock()
  if (await playedBefore(run.scenario)) {
    report({ kind: 'step', who: null, text: `${run.scenario} was played before: starting from a fresh database (about a minute)` })
    resetDatabase()
  }
  report({ kind: 'step', who: null, text: 'Clock back to Saturday 28 November, 10:00' })
  await resetWorld()

  report({ kind: 'phase', phase: 'playing' })
  await SCENES[run.scenario](stage)
  report({ kind: 'step', who: null, text: 'The scenario is played. Close the windows, or press Stop, when you are done looking.' })
  report({ kind: 'phase', phase: 'done' })
  releaseLock()
  // The windows stay open to look around; the run ends when they are closed.
  if (process.env.AUTOPILOT_HEADLESS !== '1') await stage.whenClosed()
  await stop()
} catch (e) {
  const message = e instanceof Error ? e.message.split('\n')[0] : String(e)
  report({ kind: 'failed', error: message })
  releaseLock()
  console.error(e)
  // Leave the windows open on the failed step, so it can be seen what went wrong.
  if (process.env.AUTOPILOT_HEADLESS === '1') await stage.screenshots('autopilot-failed')
  else await stage.whenClosed()
  await stop()
}
