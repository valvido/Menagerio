// A small Arbio for the brain's tests, shaped like the data pack: two cities,
// Lindenhof with a front and a back building, Kanalblick, and one flat in
// Vienna. Each test adds the notes, jobs and emails its rule is about.
import type { BrainSources } from '../index.ts'

type Rows<K extends keyof BrainSources> = NonNullable<BrainSources[K]>

export const IDS = {
  berlin: 'cty-berlin',
  vienna: 'cty-vienna',
  lindenhof: 'prp-lindenhof',
  front: 'bld-front',
  back: 'bld-back',
  kanalblick: 'prp-kanalblick',
  studio11: 'unt-studio11',
  loft31: 'unt-loft31',
  kanalLoft: 'unt-kanal-loft',
  workAndStay: 'unt-work-and-stay',
  penthouse: 'unt-penthouse',
  guestComm: 'team-gc',
  pmBerlin: 'team-pm-de',
  pmVienna: 'team-pm-at',
  sophie: 'p-sophie',
  jonas: 'p-jonas',
  katharina: 'p-katharina',
  kowalczyk: 'p-kowalczyk',
  wagner: 'p-wagner',
  owner: 'p-owner',
  brandl: 'bm:verwaltung@hv-brandl.example',
} as const

const property = (resource_id: string, layer: string, pms_id: string, doc: Record<string, unknown>): Rows<'properties'>[number] => ({
  resource_id,
  layer,
  pms_id,
  parent_pms_id: pms_id.includes('.') ? pms_id.slice(0, pms_id.lastIndexOf('.')) : null,
  doc,
})

const unit = (resource_id: string, name: string, parent_pms_id: string, profile: Record<string, unknown>, doc: Record<string, unknown> = {}): Rows<'units'>[number] => ({
  resource_id,
  pms_id: `${parent_pms_id}.${resource_id}`,
  parent_pms_id,
  name,
  doc: { profile: { name, ...profile }, ...doc },
})

const someone = (id: string, type: string, name: string, parent_id: string | null, doc: Record<string, unknown>): Rows<'people'>[number] => ({ id, type, name, parent_id, status: 'active', doc })

const PLACES: Rows<'properties'> = [
  property(IDS.berlin, 'city', '7001', { city: 'Berlin' }),
  property(IDS.vienna, 'city', '7002', { city: 'Wien' }),
  property(IDS.lindenhof, 'property', '7001.7101', {
    profile: { name: 'Lindenhof', address: { street: 'Lindenhofer Straße', houseNumber: '38' } },
    operationalInfo: { notes: 'The owner wants a call before any repair over 300 EUR.' },
    pointOfContacts: [
      { firstName: '', lastName: 'Lindenhof Grundbesitz GmbH', email: 'kontakt@lindenhof-grundbesitz.example', type: 'owner' },
      { firstName: 'Petra', lastName: 'Brandl', email: 'verwaltung@hv-brandl.example', type: 'property_manager_external' },
    ],
  }),
  property(IDS.front, 'building', '7001.7101.7201', { operationalInfo: { notes: 'Front building (Vorderhaus): central heating for the whole building, run by the building management.' } }),
  property(IDS.back, 'building', '7001.7101.7202', { operationalInfo: { notes: 'Back building (Hinterhaus): every flat has its own gas boiler.' } }),
  property(IDS.kanalblick, 'property', '7001.7102', { profile: { name: 'Kanalblick', address: { street: 'Am Kanalbogen', houseNumber: '7' } } }),
  property('bld-kanal', 'building', '7001.7102.7203', {}),
  property('prp-hofgarten', 'property', '7002.7103', { profile: { name: 'Hofgarten Residenz', address: { street: 'Hofgartengasse', houseNumber: '12' } } }),
  property('bld-hofgarten', 'building', '7002.7103.7204', {}),
]

const UNITS: Rows<'units'> = [
  unit(IDS.studio11, 'Lindenhof Studio 11', '7001.7101.7201', { unitNumber: '11', floor: 1 }),
  unit(IDS.loft31, 'Lindenhof Loft 31', '7001.7101.7202', { unitNumber: '31', floor: 3, technical: { heating: 'Gas boiler in the bathroom', boiler: 'Vaillant, installed 2009' } }),
  unit(IDS.kanalLoft, 'Kanalblick Loft', '7001.7102.7203', { unitNumber: '4.1', floor: 4 }),
  unit(IDS.workAndStay, 'Kanalblick Work and Stay', '7001.7102.7203', { unitNumber: '1.2', floor: 0 }),
  unit(IDS.penthouse, 'Hofgarten Penthouse', '7002.7103.7204', { unitNumber: 'Top 12', floor: 5 }),
]

const PEOPLE: Rows<'people'> = [
  someone(IDS.guestComm, 'Team', 'guest_comm_de_at', null, { description: 'Guest Communication.' }),
  someone(IDS.pmBerlin, 'Team', 'property_management_de', null, { description: 'Property Management Germany.', attributes: { city: 'Berlin' } }),
  someone(IDS.pmVienna, 'Team', 'property_management_at', null, { description: 'Property Management Austria.', attributes: { city: 'Wien' } }),
  someone(IDS.sophie, 'Employee', 'Sophie Wendt', IDS.pmBerlin, { description: 'Field Ops Berlin', attributes: { availability: 'On call Sat 28.11. and Sun 29.11.', languages: ['de', 'en'] } }),
  someone(IDS.jonas, 'Employee', 'Jonas Albrecht', IDS.pmBerlin, { description: 'Property Manager Berlin', attributes: { availability: 'Mon to Fri. On call this weekend: Sophie' } }),
  someone(IDS.katharina, 'Employee', 'Katharina Gruber', IDS.pmVienna, { description: 'Property Manager Vienna', attributes: { availability: 'Mon to Fri, on call this weekend' } }),
  someone(IDS.kowalczyk, 'Technician', 'Haustechnik Kowalczyk', null, { description: 'Heating and plumbing, Berlin.', attributes: { city: 'Berlin' } }),
  someone(IDS.wagner, 'Technician', 'Installateur Wagner', null, { description: 'Plumbing and heating, Vienna.', attributes: { city: 'Wien' } }),
  someone(IDS.owner, 'Owner', 'Lindenhof Grundbesitz GmbH', null, { description: 'Owner of Lindenhof.' }),
  someone('p-auto', 'Tool', 'Auto-reply', null, { description: 'Automatic guest messaging.' }),
]

/** The small Arbio, plus what a test adds. Units given by a test replace the ones with the same id. */
export function world(extra: Partial<BrainSources> = {}): BrainSources {
  const replaced = new Set((extra.units ?? []).map((u) => u.resource_id))
  return {
    properties: PLACES,
    units: [...UNITS.filter((u) => !replaced.has(u.resource_id)), ...(extra.units ?? [])],
    people: PEOPLE,
    knowledge: extra.knowledge ?? [],
    cleaningAndRepairs: extra.cleaningAndRepairs ?? [],
    emails: extra.emails ?? [],
    rules: extra.rules ?? [],
    workflows: extra.workflows ?? [],
    ...(extra.reservations ? { reservations: extra.reservations } : {}),
    ...(extra.today ? { today: extra.today } : {}),
  }
}

/** A unit of the small Arbio with other data, e.g. its notes or equipment. */
export function unitWith(id: string, doc: Record<string, unknown>): Rows<'units'>[number] {
  const base = UNITS.find((u) => u.resource_id === id)!
  const { profile, ...rest } = doc
  return { ...base, doc: { ...(base.doc as object), ...rest, profile: { ...((base.doc as { profile: object }).profile), ...(profile as object | undefined) } } }
}

export function note(id: string, title: string, body: string, createdAt: string, placeIds: string[], createdBy: string = IDS.sophie): Rows<'knowledge'>[number] {
  return {
    resource_id: id,
    status: 'published',
    ai_eligible: true,
    title,
    doc: { latestRevision: { title, bodyMarkdown: body, createdAt, createdBy, tags: [] }, links: placeIds.map((resourceId) => ({ resourceId, linkMode: 'include' })) },
  }
}

export function repair(id: number, unitId: string, name: string, day: string, notes: string | null = null, assignees: string[] = []): Rows<'cleaningAndRepairs'>[number] {
  return { job_id: id, unit_resource_id: unitId, department: 'maintenance', status: 'finished', scheduled_date: day, doc: { name, notes, assignees, finishedAt: `${day}T14:00:00+01:00` } }
}

export function cleaning(id: number, unitId: string, name: string, day: string, notes: string | null = null): Rows<'cleaningAndRepairs'>[number] {
  return { ...repair(id, unitId, name, day, notes), department: 'housekeeping' }
}

export function email(id: string, subject: string, body: string, receivedAt: string, from: { name: string; email: string }): Rows<'emails'>[number] {
  return { id, received_at: receivedAt, subject, doc: { from, body } }
}
