// The agent's tools for the people around a case (package 31), so it can do
// what Guest Communication does without a person:
//   sendEmail        tell an outside party or a back-office team, by email
//   bookTechnician   book an outside company for a job, by email
//   giveWifiDetails  send the wifi name and password again (HOW_WE_WORK 8.1)
// Emails are sent by the dispatch worker (a fake sender in the hackathon) and
// shown on the case's timeline. Owners talk only to Property Management.
import { z } from 'zod'
import { TRADES, type Trade } from '../../../domain/workflows/index.ts'
import { AGENT } from './context.ts'
import { directoryFor, resolveRecipient, sendEmail } from './email.ts'
import { lockJob, openCasesOf, refreshCase } from './jobs.ts'
import { partnersIn } from './stay.ts'
import { insertEvent } from './store.ts'
import { ensureCase, note, sayToGuest, tool, type StepResult, type ToolCtx } from './tools.ts'

const text = z.string().trim().min(1)
const jobId = z.string().regex(/^J-[0-9]+$/)

/** Sends one email for the agent: answers how it went, as a workflow step would. */
async function emailAs(ctx: ToolCtx, args: { to: string; subject: string; body: string; jobId?: string }): Promise<StepResult> {
  const { stay } = ctx.session
  if (!stay) return { outcome: 'failed', summary: 'No stay to email about' }
  const kase = ctx.session.kase ?? (await ensureCase(ctx))
  const to = await resolveRecipient(ctx.tx, stay, kase?.id ?? null, args.to)
  if ('refused' in to) {
    await note(ctx, 'agent_tool_refused', `Email not sent: ${to.refused}`, { call: 'sendEmail', to: args.to })
    return { outcome: 'failed', summary: to.refused }
  }
  // The guest's name stays in Arbio: outside parties need the place, the dates and the reference.
  const body = `${args.body}\n\n${stay.unitName} · stay ${stay.arrivalDate} to ${stay.departureDate}${kase ? ` · case ${kase.id}` : ''}\nArbio`
  await sendEmail(ctx, { to, subject: args.subject, body, caseId: kase?.id ?? null, jobId: args.jobId ?? null, by: AGENT })
  return { outcome: 'worked', summary: `Emailed ${to.name}` }
}

export const sendEmailTool = tool({
  name: 'sendEmail',
  description:
    'Email someone around the case: an outside party (the cleaning partner, a technician) or a back-office team (Property Management, Guest Experience, Central Ops, FinOps). ' +
    '"to" is an id from "directory", or one of cleaning_partner, technician (the one booked for this case), property_management, guest_experience, central_ops, finops. ' +
    'Write it in plain words: what happened, what you need from them, by when. Never email an owner (Property Management talks to owners) or the building management (use emailBuildingManagement). ' +
    'The guest does not see it; tell them yourself what happens next.',
  parameters: z.object({
    to: text.max(80),
    subject: text.max(160),
    body: text.max(4000),
    jobId: jobId.optional().describe('The job the email is about, if any'),
  }),
  whileColleagueHolds: 'suggest',
  async run(ctx, args) {
    await emailAs(ctx, args)
  },
  step: (ctx, args) => emailAs(ctx, args),
})

/** Which outside company does this trade, by what it says about itself. */
const TRADE_WORDS: Record<Trade, RegExp> = {
  heating_plumbing: /heating|plumbing|boiler|installateur/i,
  electrician: /electric/i,
  appliances: /appliance|plumbing/i,
  pest_control: /pest/i,
}

/** The guest hears that a technician is asked, never the company, a time or a price: the time comes once it is booked. */
const BOOKED_LINE = (trade: string) => `We asked ${trade} to come and fix it. You hear the time here as soon as they confirm.`
const TRADE_FOR_GUEST: Record<Trade, string> = {
  heating_plumbing: 'a heating and plumbing technician',
  electrician: 'an electrician',
  appliances: 'a technician',
  pest_control: 'a pest control company',
}

/**
 * Books an outside company for a job serving this case: the job is dispatched
 * to it and the company gets the job by email, asked for its earliest time and
 * its price (their answer comes back as a partner report). The guest is told a
 * company is asked, never a time or a price.
 */
/** The case's newest open job nobody was booked for: the one an openJob earlier in the same decision opened. */
async function newestUnbookedJob(ctx: ToolCtx, caseId: string): Promise<string | null> {
  const [row] = await ctx.tx<{ id: string }[]>`
    select j.id from jobs j join case_jobs cj on cj.job_id = j.id
    where cj.case_id = ${caseId} and j.status not in ('done', 'cancelled') and j.dispatched_to_id is null and j.kind <> 'move'
    order by j.created_at desc, j.id desc limit 1`
  return row?.id ?? null
}

async function book(ctx: ToolCtx, input: { jobId?: string; technicianId?: string; trade?: Trade; note?: string }): Promise<StepResult> {
  const { session, tx } = ctx
  const { stay, kase } = session
  const refused = async (why: string): Promise<StepResult> => {
    await note(ctx, 'agent_tool_refused', `Technician not booked: ${why}`, { call: 'bookTechnician', jobId: input.jobId })
    return { outcome: 'failed', summary: why }
  }
  if (!stay || !kase) return refused('no case to book for')
  const jobId = input.jobId ?? (await newestUnbookedJob(ctx, kase.id))
  if (!jobId) return refused('no open job on this case to book for: open one first')
  const args = { ...input, jobId }
  if (!(await openCasesOf(tx, args.jobId)).includes(kase.id)) return refused(`${args.jobId} does not serve this case`)
  const job = await lockJob(tx, args.jobId)
  if (!job || ['done', 'cancelled'].includes(job.status)) return refused(`${args.jobId} is not open`)
  const partners = await partnersIn(tx, stay.city)
  const company = args.technicianId
    ? partners.find((p) => p.id === args.technicianId)
    : args.trade
      ? partners.find((p) => TRADE_WORDS[args.trade!].test(`${p.name} ${p.description}`))
      : undefined
  if (!company) return refused(args.trade ? `no ${TRADES[args.trade]} company in ${stay.city}` : 'name a technician from "partners", or a trade')
  if (job.dispatchedToId && job.dispatchedToId !== company.id) return refused(`${args.jobId} is already booked with another company`)

  const [details] = await tx<{ details: string | null; urgency: string }[]>`select details, urgency::text from jobs where id = ${args.jobId}`
  if (!job.dispatchedToId) {
    await tx`update jobs set dispatched_to_id = ${company.id}, status = case when status = 'to_do' then 'in_progress'::job_status else status end where id = ${args.jobId}`
    await insertEvent(tx, { jobId: args.jobId, kind: 'job_dispatched', actor: AGENT, visibility: 'internal', summary: `Booked ${company.name} by email` }, ctx.stamp())
    await insertEvent(tx, { caseId: kase.id, jobId: args.jobId, kind: 'job_dispatched', actor: AGENT, visibility: 'internal', summary: `${args.jobId} ${job.title}: booked ${company.name} by email` }, ctx.stamp())
    await insertEvent(tx, { caseId: kase.id, jobId: args.jobId, kind: 'job_dispatched', actor: { kind: 'system' }, visibility: 'guest', guestLine: BOOKED_LINE(args.trade ? TRADE_FOR_GUEST[args.trade] : 'a technician') }, ctx.stamp())
  }
  // A job already booked with this company (openJob dispatched it, which emailed them) gets no second email.
  const to = job.dispatchedToId ? null : await resolveRecipient(tx, stay, kase.id, company.id)
  if (to && !('refused' in to)) {
    await sendEmail(ctx, {
      to,
      subject: `Auftrag ${args.jobId}: ${job.title}`,
      body: [
        `Hello ${company.name},`,
        `Arbio books you for this job (${details?.urgency ?? job.urgency} urgency): ${job.title}.`,
        details?.details ? `What we know: ${details.details}` : null,
        args.note ?? null,
        `Apartment: ${stay.unitName}, ${stay.city}. The guest stays until ${stay.departureDate}; visits are announced to them by us.`,
        'Please reply with your earliest time and the price, including any surcharge. Please do not promise the guest dates or money.',
        `Reference ${args.jobId} · case ${kase.id}`,
        'Arbio Property Management',
      ]
        .filter(Boolean)
        .join('\n'),
      caseId: kase.id,
      jobId: args.jobId,
      by: AGENT,
    })
  }
  ctx.out.changedJob(args.jobId)
  await refreshCase(ctx, kase.id)
  return { outcome: 'worked', jobId: args.jobId, summary: `Booked ${company.name}` }
}

export const bookTechnician = tool({
  name: 'bookTechnician',
  description:
    'Book an outside company (from "partners") for a job that serves this case: the job goes to them by email, asking for their earliest time and price. ' +
    'Call it right after openJob in the same decision to book for that job. ' +
    'Give technicianId, or a trade (heating_plumbing, electrician, appliances, pest_control) and the city\'s company for it is picked. ' +
    'Their answer comes back as a partner report: then offerDecision. The guest is told a company is asked; never promise a time or price before it is booked.',
  parameters: z.object({
    jobId: jobId.optional().describe('Leave out for the job you just opened (the case\'s newest job nobody is booked for)'),
    technicianId: z.string().optional(),
    trade: z.enum(Object.keys(TRADES) as [Trade, ...Trade[]]).optional(),
    note: text.max(1000).optional().describe('Anything else the company needs: where the boiler is, what the guest tried'),
  }),
  whileColleagueHolds: 'suggest',
  async run(ctx, args) {
    await book(ctx, args)
  },
  step: (ctx, args) => book(ctx, args),
})

type Wifi = { ssid: string | null; password: string | null; routerLocation: string | null; instructions: string | null }

/**
 * Sends the guest the wifi name and password (HOW_WE_WORK 8, step 1). Like a
 * door code, the password never passes through the model: code writes it to
 * the guest, only when the guest asks, during their stay (or the day before).
 */
async function wifi(ctx: ToolCtx): Promise<StepResult> {
  const { session, tx } = ctx
  const stay = session.stay
  const refused = async (why: string): Promise<StepResult> => {
    await note(ctx, 'agent_tool_refused', `Wifi details not given: ${why}`, { call: 'giveWifiDetails' })
    return { outcome: 'failed', summary: why }
  }
  if (!stay || session.trigger.kind !== 'guest_message' || ctx.event.actor.kind !== 'guest') return refused('only when the guest asks')
  const today = session.now.toISOString().slice(0, 10)
  const dayBefore = new Date(Date.parse(`${stay.arrivalDate}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
  if (today < dayBefore || today > stay.departureDate || ['cancelled', 'no_show', 'expired'].includes(stay.lifecycleState)) {
    return refused('only during the stay')
  }
  const [row] = await tx<{ wifi: Wifi | null }[]>`select doc -> 'profile' -> 'wifiDetails' as wifi from units where resource_id = ${stay.unitId}`
  const w = row?.wifi
  if (!w?.ssid || !w.password) return refused('no wifi details for this apartment')
  const kase = await ensureCase(ctx, { title: 'Wifi details', guestTitle: 'Wifi', urgency: 'low' })
  await sayToGuest(
    ctx,
    [`The wifi is "${w.ssid}", password ${w.password}.`, w.routerLocation ? `The router is here: ${w.routerLocation}.` : null, w.instructions].filter(Boolean).join(' '),
  )
  if (kase) {
    await insertEvent(tx, { caseId: kase.id, kind: 'wifi_details_given', actor: AGENT, visibility: 'internal', summary: `Sent the wifi details (${w.ssid})` }, ctx.stamp())
    ctx.out.changedCase(kase.id)
  }
  return { outcome: 'worked' }
}

export const giveWifiDetails = tool({
  name: 'giveWifiDetails',
  description:
    'Send the guest the wifi name, password and where the router is. Only when the guest asks or the wifi does not work. Code writes the password to the guest: never write it yourself, and do not reply about it.',
  parameters: z.object({}),
  whileColleagueHolds: 'suggest',
  async run(ctx) {
    await wifi(ctx)
  },
  step: (ctx) => wifi(ctx),
})

export { directoryFor }
