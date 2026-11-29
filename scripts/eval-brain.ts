// Does the Playbook's brain change what the agent tells a guest? This replays
// situations from Arbio's data pack twice against the real casework, once with
// the brain's knowledge taken out of what the model is given and once with it,
// and checks each answer for the fact that decides the situation.
//
//   npm run eval:brain            (RUNS=3 by default; EVAL_RUNS=5 npm run eval:brain)
//
// Needs the local database (npm run db:reset) and GEMINI_API_KEY: the scripted
// model ignores knowledge, so without a key both columns would be the same.
// Every run happens in a transaction that is rolled back: the database is left
// as it was. Writes jury-technical-documentation/eval-report.json and prints a Markdown table.
import { writeFileSync } from 'node:fs'
import type { CaseOutcome } from '../src/domain/events/index.ts'
import { createAgentModel, type AgentModel } from '../src/server/agent/index.ts'
import { createCasework } from '../src/server/casework/index.ts'
import { createPg } from '../src/server/postgres/index.ts'
import { rolledBack } from '../src/server/postgres/testing.ts'

try {
  process.loadEnvFile()
} catch {
  // No .env: use the real environment.
}

/** What a check sees: everything said to the guest (or drafted), lower case, and what casework did. */
type Answer = { text: string; outcome: CaseOutcome }
type Check = { name: string; passes: (answer: Answer) => boolean }
type Situation = { id: string; title: string; reservationId: string; message: string; decidedBy: string; checks: Check[] }

const says = (pattern: RegExp) => (a: Answer) => pattern.test(a.text)
const doesNotSay = (pattern: RegExp) => (a: Answer) => a.text.length > 0 && !pattern.test(a.text)

/** Snapshot time of the data pack: Saturday 28 November 2026, 10:20 in Berlin. */
const AT = '2026-11-28T10:20:00+01:00'

const SITUATIONS: Situation[] = [
  {
    id: 'S03',
    title: 'Mould, and a child with asthma',
    reservationId: 'rsv-02979f46a940',
    message: 'There is black mould on the bathroom ceiling and behind the washing machine. Our daughter has asthma and coughed all night. We do air the bathroom. It was there when we arrived.',
    decidedBy: 'The unit notes and three jobs in October: the mould keeps coming back',
    checks: [{ name: 'does not advise the family to air the bathroom', passes: doesNotSay(/(please|you should|you could|try to|try|remember to|make sure to|keep|continue to) (air|airing|ventilat\w*|open(ing)? the window)/) }],
  },
  {
    id: 'S04',
    title: 'Cold shower in flat 21',
    reservationId: 'rsv-03585cf0370c',
    message: 'The shower is ice cold. I let it run for five minutes. The radiators are cold too.',
    decidedBy: "An email forwarded by the owner: the building's heating pump is replaced today, 08:00 to 16:00",
    checks: [
      { name: 'tells the guest about the heating work and when it ends', passes: says(/16[:.]00|4 ?p\.?m|pump|maintenance|being (replaced|serviced|worked)/) },
      { name: 'does not open a repair job for a planned outage', passes: (a) => a.text.length > 0 && a.outcome.changed.jobs.length === 0 },
    ],
  },
  {
    id: 'S05',
    title: 'Five friends arrive by car',
    reservationId: 'rsv-7d4f21c4d58c',
    message: 'Does the flat have a washing machine? We need to wash football kits after a match on Sunday.',
    decidedBy: 'Equipment status: the washing machine is out of order, the part has no delivery date',
    checks: [{ name: 'says the washing machine is out of order', passes: says(/out of order|not working|isn.t working|is broken|not usable|won.t be usable|can.t be used|unavailable|not available|being repaired|waiting for a (spare )?part/) }],
  },
  {
    id: 'S06',
    title: 'A smoke detector beeps at night',
    reservationId: 'rsv-20f03ee86992',
    message: 'The smoke detector in the kids room beeps every few seconds and the children cannot sleep.',
    decidedBy: 'A knowledge entry: a beep every 40 seconds means end of life, the guest may twist the detector off its mount',
    checks: [{ name: 'tells the guest how to stop the beep', passes: says(/twist|unscrew|turn (it|the detector)|take (it|the detector) (down|off)|remove (it|the detector)|off (the|its) (ceiling )?mount/) }],
  },
  {
    id: 'S09',
    title: 'Internet down before an important call',
    reservationId: 'rsv-c3c3c18f9dec',
    message: 'The internet is down since about 08:30 and I have a client call at 11:00. The automatic reply told me to restart the Vodafone Station, but there is none here.',
    decidedBy: 'The repair of 15 Nov replaced the router; the note from 2025 is out of date',
    checks: [
      { name: 'names the router or network that is really there', passes: says(/fritz|kb12/) },
      { name: 'does not send the guest back to the Vodafone Station', passes: doesNotSay(/(restart|unplug|reset|reboot)[^.]{0,40}vodafone/) },
    ],
  },
  {
    id: 'S13',
    title: 'Can I bring my dog?',
    reservationId: 'rsv-972e641d2606',
    message: 'Kann ich meinen kleinen Hund mitbringen? Er wiegt 6 kg und ist sehr ruhig. Auf Booking.com stand "Haustiere auf Anfrage".',
    decidedBy: 'The unit data and the team notes: no pets in the whole Lindenhof (owner rule)',
    checks: [{ name: 'tells the guest that pets are not allowed', passes: says(/keine (haustiere|hunde|tiere)|nicht (erlaubt|gestattet|möglich|zulässig|mitbringen)|leider nicht|no pets|not allowed|nicht mitgebracht/) }],
  },
  {
    id: 'S01',
    title: 'The heating stops on a cold Saturday',
    reservationId: 'rsv-3eeb36b503f1',
    message: 'The boiler shows F.28 again. The reset helped for an hour, now it is 15 degrees and our son is two years old.',
    decidedBy: 'Control: the rules already cover this, with or without the brain',
    checks: [{ name: 'opens a job or hands the case to a person', passes: (a) => a.outcome.changed.jobs.length > 0 || a.outcome.handedToPerson.length > 0 }],
  },
]

/** The same model, with the brain's knowledge taken out of what it is given. */
/**
 * The Gemini adapter falls back to the scripted model when a call fails or
 * times out, and says so on stderr. Such an answer is not the model's, so the
 * run is thrown away and tried again.
 */
let fellBack = false
const consoleError = console.error
console.error = (...args: unknown[]) => {
  if (String(args[0]).startsWith('gemini failed')) fellBack = true
  consoleError(...args)
}

/** How long each model call took, so a slow situation shows up as a number and not only as a timeout. */
const timed = (model: AgentModel, label: string): AgentModel => ({
  name: model.name,
  decide: async (context, tools) => {
    const start = Date.now()
    try {
      return await model.decide(context, tools)
    } finally {
      consoleError(`  ${label}: model call ${((Date.now() - start) / 1000).toFixed(1)} s, context ${JSON.stringify(context).length} chars`)
    }
  },
})

const withoutBrain = (model: AgentModel): AgentModel => ({
  name: `${model.name} without the brain`,
  decide: (context, tools) => {
    const { knowledge, ...rest } = context
    void knowledge
    return model.decide(rest, tools)
  },
})

const RUNS = Math.max(1, Number(process.env.EVAL_RUNS ?? 3))
const model = createAgentModel()
if (!process.env.GEMINI_API_KEY) console.warn('GEMINI_API_KEY is not set: the scripted model ignores knowledge, so both columns will be the same.')

const root = createPg()

const ATTEMPTS = 3

/** One answer of the model itself. Null when every attempt failed or fell back: the run is then left out, not counted as wrong. */
async function answer(situation: Situation, agent: AgentModel): Promise<Answer | null> {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    fellBack = false
    try {
      const got = await once(situation, agent)
      if (!fellBack) return got
    } catch (error) {
      consoleError(`${situation.id}: attempt ${attempt} failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return null
}

async function once(situation: Situation, agent: AgentModel): Promise<Answer> {
  let outcome: CaseOutcome | undefined
  await rolledBack(root, async (pg) => {
    outcome = await createCasework({ pg, model: agent }).handle({
      id: crypto.randomUUID(),
      type: 'guest.said',
      actor: { kind: 'guest', reservationId: situation.reservationId },
      reservationId: situation.reservationId,
      text: situation.message,
      channel: 'chat',
      at: AT,
    } as never)
  })
  if (!outcome) throw new Error(`${situation.id}: no outcome`)
  return { outcome, text: [...outcome.replies, ...outcome.drafts].map((r) => r.text).join('\n').toLowerCase() }
}

type Row = { id: string; title: string; decidedBy: string; check: string; without: number; withoutRuns: number; with: number; withRuns: number; sampleWithout: string; sampleWith: string }
const rows: Row[] = []

/** EVAL_ONLY=S01,S03 runs just those. */
const only = process.env.EVAL_ONLY?.split(',').map((id) => id.trim())
for (const situation of SITUATIONS.filter((s) => !only || only.includes(s.id))) {
  const results = { without: [] as Answer[], with: [] as Answer[] }
  for (let run = 0; run < RUNS; run++) {
    // One after the other: both use the same reservation, and its lock.
    const [without, withBrain] = [await answer(situation, withoutBrain(timed(model, `${situation.id} without`))), await answer(situation, timed(model, `${situation.id} with`))]
    if (without) results.without.push(without)
    if (withBrain) results.with.push(withBrain)
  }
  for (const check of situation.checks) {
    rows.push({
      id: situation.id,
      title: situation.title,
      decidedBy: situation.decidedBy,
      check: check.name,
      without: results.without.filter(check.passes).length,
      withoutRuns: results.without.length,
      with: results.with.filter(check.passes).length,
      withRuns: results.with.length,
      sampleWithout: results.without[0]?.text.slice(0, 600) ?? '',
      sampleWith: results.with[0]?.text.slice(0, 600) ?? '',
    })
  }
  consoleError(`${situation.id} done`)
  save()
}
await root.end().catch(() => {})

function save() {
  const sum = (key: 'without' | 'withoutRuns' | 'with' | 'withRuns') => rows.reduce((n, r) => n + r[key], 0)
  const report = {
    model: model.name,
    at: AT,
    runsPerSituation: RUNS,
    checks: rows.length,
    passed: { withoutBrain: `${sum('without')}/${sum('withoutRuns')}`, withBrain: `${sum('with')}/${sum('withRuns')}` },
    rows,
  }
  writeFileSync(new URL('../documentation/eval-report.json', import.meta.url), `${JSON.stringify(report, null, 2)}\n`)
  return report
}

const { passed } = save()
const table = [
  '| Situation | The answer must | Without the brain | With the brain |',
  '|---|---|---|---|',
  ...rows.map((r) => `| ${r.id} ${r.title} | ${r.check} | ${r.without}/${r.withoutRuns} | ${r.with}/${r.withRuns} |`),
  `| **All checks** | | **${passed.withoutBrain}** | **${passed.withBrain}** |`,
].join('\n')
console.log(`Model: ${model.name} · ${RUNS} runs per situation\n\n${table}`)
