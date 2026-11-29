// The app for an e2e run (playwright.config.ts webServer), leaving the local
// database as it found it. Before the app starts, the data of the schemas the
// app writes (public, private, auth) is saved; after the app has stopped, it is
// put back in one transaction. Cases, messages, jobs and guest sign-ins the run
// made are gone, and whatever was there before (the admin mock, your dev data,
// the 2FA setting) is back as it was.
//
//   npx tsx e2e/support/clean-db-server.ts            save, run `npm run dev`, restore
//   npx tsx e2e/support/clean-db-server.ts restore    put back a snapshot an interrupted run left
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/** The local Supabase database container (supabase/config.toml project_id), as `npm run db:mock` uses it. */
const CONTAINER = 'supabase_db_Menagerio'
/** Where the app and Supabase Auth write. Storage is left alone: no scenario uploads a file. */
const SCHEMAS = ['public', 'private', 'auth']
/** Gitignored. Removed once restored; still here means a run was interrupted before it could restore. */
const SNAPSHOT = 'playwright/.cache/e2e-db-before.sql'

/** psql or pg_dump inside the container, as the local superuser: restoring needs triggers and foreign keys off. */
function inDb(command: 'psql' | 'pg_dump', args: string[], input?: string): string {
  return execFileSync('docker', ['exec', '-i', CONTAINER, command, '-U', 'supabase_admin', '-d', 'postgres', ...args], {
    input,
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
}

function save() {
  const data = inDb('pg_dump', ['--data-only', ...SCHEMAS.map((s) => `--schema=${s}`)])
  mkdirSync(dirname(SNAPSHOT), { recursive: true })
  writeFileSync(SNAPSHOT, data)
}

/**
 * Empties every table of SCHEMAS and loads the snapshot, all in one transaction:
 * if anything fails, nothing changes. Triggers are off while it runs
 * (session_replication_role = replica), so append-only guards, updated_at
 * stamps and the foreign keys between the tables do not fire on the way back.
 */
function restore() {
  const tables = inDb('psql', ['-At', '-c', `select string_agg(format('%I.%I', schemaname, tablename), ', ') from pg_tables where schemaname in (${SCHEMAS.map((s) => `'${s}'`).join(', ')})`]).trim()
  const sql = `set session_replication_role = replica;\ntruncate table ${tables};\n${readFileSync(SNAPSHOT, 'utf8')}`
  inDb('psql', ['-q', '-v', 'ON_ERROR_STOP=1', '--single-transaction'], sql)
  rmSync(SNAPSHOT)
}

function fail(message: string): never {
  console.error(`e2e database: ${message}`)
  process.exit(1)
}

if (process.argv[2] === 'restore') {
  if (!existsSync(SNAPSHOT)) fail(`no snapshot at ${SNAPSHOT}, nothing to restore`)
  restore()
  console.log('e2e database: restored to how it was before the interrupted run')
  process.exit(0)
}

if (existsSync(SNAPSHOT)) {
  fail(
    `an earlier run was interrupted before it put the database back. Its snapshot is at ${SNAPSHOT}: ` +
      'run `npx tsx e2e/support/clean-db-server.ts restore` to go back to before that run, or delete the file to keep the database as it is now.',
  )
}
try {
  save()
} catch (error) {
  fail(`could not save the local database (is Supabase running?): ${(error as Error).message}`)
}

// Playwright stops the web server by signalling its whole process group (gracefulShutdown in
// playwright.config.ts). The app gets the signal too and exits; this process waits for that,
// then restores. A second signal while restoring changes nothing: the restore finishes first.
let stopping = false
const app = spawn('npm', ['run', 'dev'], { stdio: 'inherit', env: process.env })
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
  process.on(signal, () => {
    if (stopping) return
    stopping = true
    if (app.exitCode === null && app.signalCode === null) app.kill(signal)
  })
}
app.on('exit', (code) => {
  try {
    restore()
    console.log('e2e database: put back as it was before the run')
  } catch (error) {
    fail(`could not put the database back: ${(error as Error).message}. The snapshot stays at ${SNAPSHOT}.`)
  }
  process.exit(code ?? 0)
})
