// Live smoke check of the real partner adapters, run by hand (never in npm test):
//   npx tsx scripts/smoke-partners.ts
// Reads the keys from .env and never prints them.
// - Tavily: one search with no personal data.
// - ClickHouse: a throwaway table: create, insert sample rows, read the
//   Overview back and compare it with the in-memory computation, then drop it.
// - Vonage: checks the credentials (account balance). Sends one SMS only when
//   DEMO_SMS_TO is set, and only to that number.
import { createClient } from '@clickhouse/client'
import { Vonage } from '@vonage/server-sdk'
import { dispatchFromEnv } from '../src/server/dispatch/index.ts'
import { clickhouseLog, overviewOf, type LogRow } from '../src/server/insights/index.ts'
import { createLookup } from '../src/server/lookup/index.ts'

try {
  process.loadEnvFile()
} catch {
  // No .env: use the real environment.
}
const env = process.env
const results: string[] = []
const report = (name: string, ok: boolean, detail: string) => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`)
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300)

async function tavily() {
  if (!env.TAVILY_API_KEY) return report('tavily', false, 'TAVILY_API_KEY not set')
  const lookup = createLookup(env)
  try {
    const r = await lookup.search('pharmacy open on Sunday Berlin Kreuzberg')
    report('tavily', lookup.name === 'tavily' && r.findings.length > 0, `${lookup.name}: ${r.findings.length} findings, answer ${r.answer ? 'yes' : 'no'}, first ${r.findings[0]?.url ?? '-'}`)
  } catch (e) {
    report('tavily', false, message(e))
  }
}

async function clickhouse() {
  if (!env.CLICKHOUSE_URL) return report('clickhouse', false, 'CLICKHOUSE_URL not set')
  const table = `menagerio_smoke_${Date.now()}`
  const log = clickhouseLog({ url: env.CLICKHOUSE_URL, username: env.CLICKHOUSE_USER, password: env.CLICKHOUSE_PASSWORD, table })
  const at = (hhmm: string, sec = 0) => new Date(new Date(`2026-11-28T${hhmm}:00+01:00`).getTime() + sec * 1000).toISOString()
  let n = 0
  const ev = (caseId: string, kind: string, when: string, actorKind = 'agent', db = 'smoke'): LogRow => ({ db, source: 'event', id: String(++n), caseId, jobId: null, kind, actorKind, visibility: 'internal', at: when })
  const msg = (caseId: string, actorKind: string, when: string): LogRow => ({ db: 'smoke', source: 'message', id: `m-${++n}`, caseId, jobId: null, kind: 'message', actorKind, visibility: 'guest', at: when })
  const rows: LogRow[] = [
    ev('C-1', 'case_opened', at('09:00')), msg('C-1', 'guest', at('09:00')), msg('C-1', 'agent', at('09:00', 4)), ev('C-1', 'case_resolved', at('10:30')),
    ev('C-2', 'case_opened', at('10:00')), msg('C-2', 'guest', at('10:00')), msg('C-2', 'agent', at('10:00', 9)), ev('C-2', 'needs_you', at('10:05')),
    ev('C-3', 'case_opened', at('11:00')), msg('C-3', 'guest', at('11:00')), msg('C-3', 'colleague', at('11:00', 30)), ev('C-3', 'taken_over', at('11:01'), 'colleague'),
  ]
  const now = new Date('2026-11-28T18:00:00+01:00')
  const admin = createClient({ url: env.CLICKHOUSE_URL, username: env.CLICKHOUSE_USER || 'default', password: env.CLICKHOUSE_PASSWORD ?? '' })
  try {
    await log.append(rows)
    await log.append(rows.slice(0, 2)) // a re-shipped row must not count twice
    // An older database's rows, with ids the new one reuses: kept apart by db.
    await log.append([ev('C-1', 'case_opened', at('08:00'), 'agent', 'smoke-old'), ev('C-9', 'needs_you', at('08:00'), 'agent', 'smoke-old')])
    const [fromClickhouse, lastId, ids] = [await log.overview(now, 'smoke'), await log.lastEventId('smoke'), await log.messageIds('smoke')]
    const expected = overviewOf(rows, now)
    const same = JSON.stringify(fromClickhouse) === JSON.stringify(expected)
    report('clickhouse', same && lastId === Number(rows.filter((r) => r.source === 'event').at(-1)!.id) && ids.size === 6,
      `table ${table}: overview ${same ? 'matches' : `differs: ${JSON.stringify(fromClickhouse)} vs ${JSON.stringify(expected)}`}; lastEventId ${lastId}; ${ids.size} message ids`)
  } catch (e) {
    report('clickhouse', false, message(e))
  } finally {
    await admin.command({ query: `DROP TABLE IF EXISTS ${table}` }).catch(() => {})
    await admin.close()
  }
}

async function vonage() {
  if (!env.VONAGE_API_KEY || !env.VONAGE_API_SECRET) return report('vonage', false, 'VONAGE_API_KEY / VONAGE_API_SECRET not set')
  try {
    const balance = await new Vonage({ apiKey: env.VONAGE_API_KEY, apiSecret: env.VONAGE_API_SECRET }).accounts.getBalance()
    report('vonage credentials', true, `account balance read (${Number(balance.value).toFixed(2)} EUR)`)
  } catch (e) {
    return report('vonage credentials', false, message(e))
  }
  if (!env.DEMO_SMS_TO) return report('vonage sms', true, 'skipped: DEMO_SMS_TO is not set, so no SMS was sent')
  const { sms, demoSmsTo } = dispatchFromEnv(env, () => {})
  const masked = demoSmsTo ? `${demoSmsTo.slice(0, 3)}…${demoSmsTo.slice(-4)}` : '-'
  try {
    const id = await sms.send({ to: demoSmsTo!, text: 'Menagerio smoke check: the SMS adapter works.' })
    report('vonage sms', sms.name === 'vonage', `one SMS sent to DEMO_SMS_TO (${masked}) via ${sms.name}, status 0, message id ${id ?? '-'}`)
  } catch (e) {
    report('vonage sms', false, `to ${masked}: ${message(e)}`)
  }
}

await tavily()
await clickhouse()
await vonage()
console.log(results.join('\n'))
process.exitCode = results.some((r) => r.startsWith('FAIL')) ? 1 : 0
