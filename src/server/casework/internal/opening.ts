// Every case opens properly. The model is told to call openCase first for a new
// problem, but it may skip it or propose it after the job. Casework does not
// rely on that: before a guest's decision is applied, openCase is moved to the
// front, or, when the model skipped it, written from the strongest signal in
// the same decision (the job it opened, the rule it followed). A case is never
// less urgent than the job opened for it.
import { z } from 'zod'
import type { ToolCall } from '../../agent/index.ts'
import type { Tx } from '../../postgres/index.ts'
import type { Fetched } from './tools.ts'
import { openCaseArgs, shorten } from './tools.ts'

/** One call of a decision, with what its tool fetched before apply. */
export type Planned = { call: ToolCall; fetched?: Fetched }

type Urgency = 'urgent' | 'high' | 'medium' | 'low'
const URGENCIES: Urgency[] = ['urgent', 'high', 'medium', 'low']

/** The most urgent of the given urgencies; anything that is not one is ignored. */
export function mostUrgent(values: unknown[]): Urgency | null {
  const ranks = values.map((v) => URGENCIES.indexOf(v as Urgency)).filter((r) => r >= 0)
  return ranks.length ? URGENCIES[Math.min(...ranks)] : null
}

/** Calls that put something on a case, so it must be open before they run. */
// findAnotherPlace (moves.ts) also opens its own case ("Another place to stay") when the model did not.
const NEEDS_CASE = new Set(['openJob', 'followRule', 'handToPerson', 'followWorkflow', 'findAnotherPlace'])

/** What the guest sees as their request's title, by the words in a job, rule or message. */
const TOPICS: [RegExp, string][] = [
  [/\b(heat\w*|radiators?|boiler|thermostat|f\.?\s?28|heizung)\b/i, 'Heating'],
  [/\b(hot water|cold shower|warmwasser)\b/i, 'Hot water'],
  [/\b(leak\w*|flood\w*|water damage|dripping)\b/i, 'Water leak'],
  [/\b(power|electricity|fuse|no light|strom)\b/i, 'Electricity'],
  [/\b(wifi|wi-fi|wlan|internet|router)\b/i, 'Wi-Fi'],
  // Not "door" alone: a fridge or shower door is no reason to say "Getting in".
  [/\b(locked out|keypad|key ?box|smart ?lock|door code|(front|apartment|house|building|entrance) door|can'?t get in|cannot get in|schloss)\b/i, 'Getting in'],
  [/(?<!\b(fridge|freezer|shower|oven|cupboard|wardrobe|closet|cabinet|balcony|bathroom|toilet) )\bdoor\b.{0,30}?\b(won'?t|doesn'?t|does not|will not|isn'?t|is not|can'?t|cannot) (open|unlock)\b/i, 'Getting in'],
  [/\b(clean\w*|dirty|linen|rubbish|trash)\b/i, 'Cleaning'],
  [/\b(noise|noisy|loud)\b/i, 'Noise'],
  [/\b(hotel|another (apartment|flat|place)|money back|refund)\b/i, 'Another place to stay'],
]
const topic = (text: string | undefined) => (text ? TOPICS.find(([words]) => words.test(text))?.[1] : undefined)

const BY_CATEGORY: Record<string, string> = { access: 'Getting in', cleaning: 'Cleaning', repair: 'Repair', building: 'Building' }
const BY_JOB_KIND: Record<string, string> = { repair: 'Repair', check: 'A check', cleaning: 'Cleaning', bring_item: 'Something you need' }

const jobArgs = z.object({ kind: z.string().optional(), title: z.string().trim().min(1).optional(), urgency: z.string().optional() })
const ruleArgs = z.object({ ruleId: z.uuid() })

/**
 * The calls of a guest's decision in the order they run, with openCase first.
 * `coreTools`: casework's own tools. When the model skipped openCase in a
 * decision with another tool (a door or lookup tool), that tool opens the case
 * with its own title; a tool that needs it more urgent raises it (ensureCase).
 */
export async function withCaseOpening(tx: Tx, planned: Planned[], guestText: string, coreTools: Set<string>): Promise<Planned[]> {
  const jobs = planned.filter((p) => p.call.name === 'openJob').map((p) => jobArgs.safeParse(p.call.args).data ?? {})
  const jobUrgency = mostUrgent(jobs.map((j) => j.urgency))
  const opening = planned.find((p) => p.call.name === 'openCase')
  const proposed = opening ? openCaseArgs.safeParse(opening.call.args) : null
  if (opening && proposed?.success) {
    const urgency = mostUrgent([proposed.data.urgency, jobUrgency]) ?? proposed.data.urgency
    return [{ ...opening, call: { ...opening.call, args: { ...proposed.data, urgency } } }, ...planned.filter((p) => p !== opening)]
  }
  // An openCase that fails its checks (a guestTitle too long) is refused when it runs: the case is opened here instead.
  if (!opening && !planned.some((p) => NEEDS_CASE.has(p.call.name))) return planned
  if (planned.some((p) => !coreTools.has(p.call.name))) return planned

  const job = jobs.find((j) => j.urgency === jobUrgency) ?? jobs[0]
  const ruleId = planned.map((p) => (p.call.name === 'followRule' ? ruleArgs.safeParse(p.call.args).data?.ruleId : undefined)).find(Boolean)
  const [rule] = ruleId ? await tx<{ title: string; category: string }[]>`select title, category::text from rules where id = ${ruleId} and status = 'active'` : []
  // What the model's own openCase got right, when only part of it failed its checks.
  const model = (opening?.call.args ?? {}) as Record<string, unknown>
  const modelTitle = openCaseArgs.shape.title.safeParse(model.title).data
  const modelGuestTitle = openCaseArgs.shape.guestTitle.safeParse(model.guestTitle).data
  const title = modelTitle ?? shorten(job?.title ?? rule?.title ?? guestText, 200)
  const guestTitle =
    modelGuestTitle ??
    topic(job?.title) ?? topic(rule?.title) ?? BY_CATEGORY[rule?.category ?? ''] ?? BY_JOB_KIND[job?.kind ?? ''] ?? topic(guestText) ?? 'Your request'
  const modelUrgency = model.urgency
  const call: ToolCall = { name: 'openCase', args: { title, guestTitle, urgency: mostUrgent([jobUrgency, modelUrgency]) ?? 'medium' } }
  return [{ call }, ...planned]
}
