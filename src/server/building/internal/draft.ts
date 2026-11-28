// The agent's tool: draft the emergency email to the building management when
// a problem is the building's. Property Management reads, edits and sends it;
// nothing goes out from here.
import { z } from 'zod'
import { emailFactsSchema, flatsLine, germanPlace } from '../../../domain/building/index.ts'
import { buildingName, type PlaceRecord } from '../../../domain/places/index.ts'
import { addToTimeline, ensureCase, note, tool, type ActorRow, type Tool, type ToolCtx } from '../../casework/index.ts'
import type { Tx } from '../../postgres/index.ts'

const AGENT: ActorRow = { kind: 'agent' }
const german = (max: number, what: string) => z.string().trim().min(1).max(max).describe(what)

const args = z.strictObject({
  problem: german(200, 'In German: what is wrong in the building, e.g. "Keine Heizung und kein Warmwasser"'),
  since: german(200, 'In German: since when, e.g. "Sa 28.11., ca. 07:00"'),
  found: german(1000, 'In German: what we found so far, e.g. "Mehrere Wohnungen ohne Heizung; Heizungsraum verschlossen"'),
  guests: german(500, 'In German: the guests at risk, e.g. "Familie mit Kleinkind; eine Anreise um 23:30"'),
  call: z.string().trim().max(500).optional().describe('In German: our call to their emergency line, if we made one'),
})

export type Contact = { name: string; email: string }

/** The building management of a building: its own contact, else its property's. Null when none is on file. */
export async function contactOf(tx: Tx, buildingId: string): Promise<Contact | null> {
  const [row] = await tx<Contact[]>`
    select c.name, c.email from building_contacts c
    where c.place_resource_id = ${buildingId}
       or c.place_resource_id = (select p.resource_id from properties b join properties p on p.pms_id = b.parent_pms_id where b.resource_id = ${buildingId})
    order by (c.place_resource_id = ${buildingId}) desc limit 1`
  return row ?? null
}

/** The building's name in German and its property's name, from Arbio's places. */
async function placeOf(tx: Tx, buildingId: string): Promise<{ place: string; propertyName: string | null }> {
  const rows = await tx<PlaceRecord[]>`
    select p.resource_id, p.layer, p.pms_id, p.parent_pms_id, p.id_reference, p.doc from properties p
    where p.resource_id = ${buildingId}
       or p.pms_id = (select parent_pms_id from properties where resource_id = ${buildingId})
       or p.parent_pms_id = (select parent_pms_id from properties where resource_id = ${buildingId})`
  const self = rows.find((r) => r.resource_id === buildingId)
  const parent = rows.find((r) => r.pms_id === self?.parent_pms_id)
  const book = { properties: rows, units: [], reservationUnits: new Map() }
  return { place: germanPlace(buildingName(buildingId, book)), propertyName: parent ? buildingName(parent.resource_id, book) : null }
}

/**
 * Drafts the email, or updates the building's open draft: one draft per
 * building, for every open case the building's open job serves.
 */
async function draft(ctx: ToolCtx, input: z.infer<typeof args>) {
  const { session, tx } = ctx
  const buildingId = session.stay?.buildingId
  if (!buildingId) return note(ctx, 'agent_tool_refused', 'Refused emailBuildingManagement: the stay has no building', { call: 'emailBuildingManagement' })
  const kase = await ensureCase(ctx)
  if (!kase) return
  const contact = await contactOf(tx, buildingId)
  if (!contact) return note(ctx, 'agent_tool_refused', 'No building management on file for this building: tell Property Management', { call: 'emailBuildingManagement' })

  // One draft per building, also when two guests report at the same moment.
  await tx`select pg_advisory_xact_lock(hashtext(${`building-email:${buildingId}`}))`
  const [job] = await tx<{ id: string }[]>`
    select id from jobs where scope = 'multi_unit' and property_resource_id = ${buildingId} and status not in ('done', 'cancelled')
    order by created_at desc limit 1`
  const [existing] = await tx<{ id: string; case_ids: string[]; job_id: string | null }[]>`
    select id::text, case_ids, job_id from building_emails where place_resource_id = ${buildingId} and status = 'draft' for update`
  const served = job
    ? (await tx<{ case_id: string }[]>`
        select cj.case_id from case_jobs cj join cases c on c.id = cj.case_id where cj.job_id = ${job.id} and c.status <> 'resolved'`).map((r) => r.case_id)
    : []
  const caseIds = [...new Set([...(existing?.case_ids ?? []), kase.id, ...served])].sort()
  const units = await tx<{ name: string }[]>`
    select u.name from cases c join reservations r on r.resource_id = c.reservation_resource_id join units u on u.resource_id = r.unit_resource_id
    where c.id = any(${caseIds})`
  const { place, propertyName } = await placeOf(tx, buildingId)
  const facts = emailFactsSchema.parse({ place, flats: flatsLine(units.map((u) => u.name), propertyName), ...input })
  const jobId = existing?.job_id ?? job?.id ?? null

  const [row] = existing
    ? await tx<{ id: string }[]>`
        update building_emails set facts = ${tx.json(facts)}, case_ids = ${caseIds}, job_id = ${jobId} where id = ${existing.id} returning id::text`
    : await tx<{ id: string }[]>`
        insert into building_emails (place_resource_id, job_id, case_ids, to_name, to_address, facts, drafted_at)
        values (${buildingId}, ${jobId}, ${caseIds}, ${contact.name}, ${contact.email}, ${tx.json(facts)}, ${session.now})
        returning id::text`
  const summary = `${existing ? 'Updated the draft of' : 'Drafted'} an emergency email to ${contact.name}, for Property Management to send`
  await addToTimeline(tx, { caseId: kase.id, jobId, kind: 'building_email_drafted', actor: AGENT, visibility: 'internal', summary, data: { emailId: row.id } }, ctx.stamp())
  ctx.out.changedCase(kase.id)
  if (jobId) ctx.out.changedJob(jobId)
}

/** The agent's tool for a problem that is the building's (central heating, the house door, the lift). */
export function buildingTools(): Tool[] {
  return [
    tool({
      name: 'emailBuildingManagement',
      description:
        "Draft the emergency email to the building management (Hausverwaltung) when the problem is the building's, not the flat's: e.g. several flats in one building without heating. Write the facts in German. Property Management reads and sends it; the building management answers on a form and the guests are told.",
      parameters: args,
      whileColleagueHolds: 'run',
      run: draft,
    }),
  ]
}
