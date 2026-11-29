// Emails to the people around a case (package 31). Outside parties (a cleaning
// partner, a technician) and the back-office teams are told by email; the
// dispatch worker sends it (a fake sender in the hackathon: nothing leaves).
// Every email is also a line on the case's timeline, so a colleague sees who
// was told what without opening the outbox.
//
// The directory is who the agent may know about for one stay: Arbio's teams
// and colleagues, the outside companies and cleaners of the stay's city, and
// the owner and building management of its building. Owners talk only to
// Property Management, so the agent never emails one.
import type { Tx } from '../../postgres/index.ts'
import { AGENT, type Ctx } from './context.ts'
import { teamFor, type Stay } from './stay.ts'
import { insertEvent, type ActorRow } from './store.ts'

/** Who someone in the directory is, for the agent. */
export type DirectoryRole =
  | 'team'
  | 'colleague'
  | 'technician'
  | 'cleaning_partner'
  | 'cleaner'
  | 'owner'
  | 'building_management'

/** One person, team or company the agent may know about for a stay. */
export type DirectoryEntry = {
  /** A people id, or "contact:<kind>:<pmsId>" for a building's contact that is not in people. */
  id: string
  name: string
  role: DirectoryRole
  /** The team they belong to, e.g. "property_management_de". */
  team: string | null
  /** What they do, from their description. */
  about: string
  availability: string | null
  languages: string[]
  /** Whether the agent may email them with sendEmail; when not, why. */
  email: { may: true } | { may: false; why: string }
}

type Person = {
  id: string
  type: string
  name: string
  parent_id: string | null
  description: string | null
  availability: string | null
  city: string | null
  languages: string[] | null
  email: string | null
}

const CITY_IN_DATA: Record<Stay['city'], string> = { Berlin: 'Berlin', Vienna: 'Wien' }

/** People of the stay's city (and those who work for every city). Owners come from the building instead. */
async function peopleFor(tx: Tx, city: Stay['city']): Promise<Person[]> {
  return tx<Person[]>`
    select id, type, name, parent_id, doc ->> 'description' as description,
           doc -> 'attributes' ->> 'availability' as availability, doc -> 'attributes' ->> 'city' as city,
           array(select jsonb_array_elements_text(coalesce(doc -> 'attributes' -> 'languages', '[]'::jsonb))) as languages,
           (select c ->> 'value' from jsonb_array_elements(coalesce(doc -> 'contacts', '[]'::jsonb)) c where c ->> 'type' = 'email' limit 1) as email
    from people
    where type in ('Team', 'Employee', 'Technician', 'Cleaner') and status = 'active'
      and (doc -> 'attributes' ->> 'city' is null or doc -> 'attributes' ->> 'city' in (${CITY_IN_DATA[city]}, 'Remote'))
    order by type, name`
}

type Contact = { type: string; pms_id: string; name: string; email: string | null; phone: string | null }

/** The owner and building management named on the unit's building and property. */
async function contactsOf(tx: Tx, unitId: string): Promise<Contact[]> {
  return tx<Contact[]>`
    select c ->> 'type' as type, p.pms_id,
           trim(coalesce(c ->> 'firstName', '') || ' ' || coalesce(c ->> 'lastName', '')) as name,
           c ->> 'email' as email, c ->> 'phone' as phone
    from units u
    join properties p on u.parent_pms_id = p.pms_id or u.parent_pms_id like p.pms_id || '.%'
    cross join lateral jsonb_array_elements(coalesce(p.doc -> 'pointOfContacts', '[]'::jsonb)) c
    where u.resource_id = ${unitId} and c ->> 'type' in ('owner', 'property_manager_external')
    order by length(p.pms_id) desc`
}

const OWNERS_VIA_PM = 'owners talk only to Property Management: email Property Management and ask them'
const BUILDING_VIA_PM = 'use emailBuildingManagement: Property Management sends it'

/**
 * Who the agent may know about for this stay: Arbio's teams and colleagues,
 * the city's technicians, cleaning partner and cleaners, and the building's
 * owner and building management. No addresses: the agent names who, code finds where.
 */
export async function directoryFor(tx: Tx, stay: Stay): Promise<DirectoryEntry[]> {
  const people = await peopleFor(tx, stay.city)
  const teams = new Map(people.filter((p) => p.type === 'Team').map((p) => [p.id, p.name]))
  const cleaningTeam = await teamFor(tx, stay.city, 'cleaning_partner')
  const entries: DirectoryEntry[] = people.map((p) => {
    const role: DirectoryRole =
      p.type === 'Technician' ? 'technician' : p.type === 'Cleaner' ? 'cleaner' : p.id === cleaningTeam ? 'cleaning_partner' : p.type === 'Team' ? 'team' : 'colleague'
    return {
      id: p.id,
      name: p.name,
      role,
      team: p.parent_id ? (teams.get(p.parent_id) ?? null) : null,
      about: p.description ?? '',
      availability: p.availability,
      languages: p.languages ?? [],
      email: p.email ? { may: true } : { may: false, why: role === 'cleaner' ? 'email their cleaning partner instead' : 'no email address' },
    }
  })
  const seen = new Set<string>()
  for (const c of await contactsOf(tx, stay.unitId)) {
    const role: DirectoryRole = c.type === 'owner' ? 'owner' : 'building_management'
    if (seen.has(role)) continue // the most specific layer wins (building before property)
    seen.add(role)
    entries.push({
      id: `contact:${role}:${c.pms_id}`,
      name: c.name || (role === 'owner' ? 'The owner' : 'The building management'),
      role,
      team: null,
      about: role === 'owner' ? 'Owns the apartment. Repairs above budget or changes to the flat need their consent in writing.' : 'Hausverwaltung: runs the common parts (central heating, house door, garage). Not Arbio.',
      availability: null,
      languages: [],
      email: { may: false, why: role === 'owner' ? OWNERS_VIA_PM : BUILDING_VIA_PM },
    })
  }
  return entries
}

/** A person in people with an email address. */
type Recipient = { personId: string; name: string; address: string }

async function recipient(tx: Tx, personId: string): Promise<Recipient | null> {
  const [row] = await tx<{ name: string; address: string | null }[]>`
    select name, (select c ->> 'value' from jsonb_array_elements(coalesce(doc -> 'contacts', '[]'::jsonb)) c where c ->> 'type' = 'email' limit 1) as address
    from people where id = ${personId} and type <> 'Owner'`
  return row?.address ? { personId, name: row.name, address: row.address } : null
}

/**
 * The colleague who reads a team's email: a team has no inbox of its own, so
 * its manager (a member whose description says so), else its first member with an address.
 */
async function teamInbox(tx: Tx, teamId: string): Promise<Recipient | null> {
  const own = await recipient(tx, teamId)
  if (own) return own
  const [member] = await tx<{ id: string }[]>`
    select id from people
    where parent_id = ${teamId} and status = 'active' and type = 'Employee'
      and exists (select 1 from jsonb_array_elements(coalesce(doc -> 'contacts', '[]'::jsonb)) c where c ->> 'type' = 'email')
    order by (doc ->> 'description' ilike '%manager%') desc, name limit 1`
  return member ? recipient(tx, member.id) : null
}

/** The roles a workflow step emails (catalog EMAIL_TO). */
export type EmailRole = 'cleaning_partner' | 'technician' | 'property_management' | 'guest_experience' | 'central_ops' | 'finops'

/** The technician dispatched to the case's latest open job, if any. */
async function technicianOfCase(tx: Tx, caseId: string): Promise<string | null> {
  const [row] = await tx<{ id: string }[]>`
    select j.dispatched_to_id as id from jobs j join case_jobs cj on cj.job_id = j.id
    where cj.case_id = ${caseId} and j.dispatched_to_id is not null and j.status not in ('done', 'cancelled')
    order by j.created_at desc limit 1`
  return row?.id ?? null
}

/**
 * Who `to` is: a people id from the directory, or a role the stay's city fills.
 * Answers why not when nobody may be emailed that way.
 */
export async function resolveRecipient(tx: Tx, stay: Stay, caseId: string | null, to: string): Promise<Recipient | { refused: string }> {
  if (to.startsWith('contact:owner')) return { refused: OWNERS_VIA_PM }
  if (to.startsWith('contact:building_management')) return { refused: BUILDING_VIA_PM }
  const team = async (name: string) => (await tx<{ id: string }[]>`select id from people where type = 'Team' and name = ${name}`)[0]?.id ?? null
  let personId: string | null
  switch (to) {
    case 'cleaning_partner':
      personId = await teamFor(tx, stay.city, 'cleaning_partner')
      break
    case 'property_management':
      personId = await teamFor(tx, stay.city, 'property_management')
      break
    case 'guest_experience':
    case 'central_ops':
    case 'finops':
      personId = await team(to)
      break
    case 'technician':
      personId = caseId ? await technicianOfCase(tx, caseId) : null
      if (!personId) return { refused: 'no technician is booked for this case yet: book one first' }
      break
    default: {
      const [row] = await tx<{ type: string }[]>`select type from people where id = ${to}`
      if (!row) return { refused: `nobody with id ${to} in the directory` }
      if (row.type === 'Owner') return { refused: OWNERS_VIA_PM }
      personId = to
    }
  }
  if (!personId) return { refused: `nobody for ${to}` }
  const [kind] = await tx<{ type: string }[]>`select type from people where id = ${personId}`
  const found = kind?.type === 'Team' ? await teamInbox(tx, personId) : await recipient(tx, personId)
  return found ?? { refused: `no email address for ${to}` }
}

/**
 * Queues one email and writes it on the case's timeline (internal), so the
 * admin sees who was told what. The same email to the same person for the same
 * case is sent once. Answers whether a new email was queued.
 */
export async function sendEmail(
  ctx: Ctx,
  input: { to: Recipient; subject: string; body: string; caseId: string | null; jobId?: string | null; by: ActorRow },
): Promise<boolean> {
  const { tx } = ctx
  const dedupeKey = `email:${input.caseId ?? input.jobId ?? 'none'}:${input.to.personId}:${input.subject}`
  const [row] = await tx<{ id: string }[]>`
    insert into notifications (channel, to_address, to_person_id, case_id, job_id, subject, body, dedupe_key)
    values ('email', ${input.to.address}, ${input.to.personId}, ${input.caseId}, ${input.jobId ?? null}, ${input.subject}, ${input.body}, ${dedupeKey})
    on conflict (dedupe_key) do nothing
    returning id::text`
  if (!row) return false
  const line = {
    kind: 'email_sent',
    actor: input.by,
    visibility: 'internal' as const,
    summary: `Email to ${input.to.name}: ${input.subject}`,
    data: { notificationId: row.id, to: input.to.name, toPersonId: input.to.personId, address: input.to.address, subject: input.subject, body: input.body },
  }
  if (input.caseId) {
    await insertEvent(tx, { caseId: input.caseId, ...(input.jobId ? { jobId: input.jobId } : {}), ...line }, ctx.stamp())
    ctx.out.changedCase(input.caseId)
  } else if (input.jobId) {
    await insertEvent(tx, { jobId: input.jobId, ...line }, ctx.stamp())
  }
  if (input.jobId) ctx.out.changedJob(input.jobId)
  return true
}

/**
 * Emails a role (cleaning_partner, central_ops…) or a directory id about a
 * case, as the agent: for tools outside casework (the stay changes). Answers
 * whether an email was queued; nobody to email for the role is no error.
 */
export async function emailFor(ctx: Ctx, input: { stay: Stay; caseId: string | null; to: string; subject: string; body: string }): Promise<boolean> {
  const to = await resolveRecipient(ctx.tx, input.stay, input.caseId, input.to)
  if ('refused' in to) return false
  return sendEmail(ctx, { to, subject: input.subject, body: input.body, caseId: input.caseId, by: AGENT })
}
