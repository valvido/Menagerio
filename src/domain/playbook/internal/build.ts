// Builds the brain from Arbio's records. Deterministic: the same rows give the
// same graph, so the screen, the agent and the tests all see one brain.
//
// Three steps, the way a knowledge graph is usually made:
//   1. every record becomes a typed node with its source (places, equipment,
//      place facts, knowledge entries, past jobs, emails, people, rules);
//   2. what a record points at, or names in plain text (an email's address, a
//      job's technician), is resolved to the node it means and linked, and
//      every link is checked against the ontology;
//   3. the sources are compared and what needs checking is worked out (findings.ts).
import { TEAMS, teamLabel } from '../../teams/index.ts'
import { findingsOf, type Claim } from './findings.ts'
import type { Brain, BrainEdge, BrainNode, BrainSources } from './model.ts'
import { TOPICS, TOPIC_IDS, relationAllows, topicsIn, type RelationId, type TeamKind, type TopicId } from './ontology.ts'
import { arr, clip, germanDates, hideSecrets, norm, obj, plain, str } from './text.ts'

const TEXT_MAX = 700
/** A node is linked to the topics it is mostly about, not to every word it mentions. */
const TOPICS_PER_NODE = 2

const sentence = (...parts: (string | false | null | undefined)[]) =>
  parts
    .filter((p): p is string => Boolean(p))
    .map((p) => (/[.!?…]$/.test(p) ? p : `${p}.`))
    .join(' ')

function teamKindOf(name: string, description: string): TeamKind | null {
  if (name === TEAMS.guestCommunication) return 'guest_communication'
  if (name === TEAMS.propertyManagementBerlin || name === TEAMS.propertyManagementVienna) return 'property_management'
  if (name === TEAMS.guestExperience) return 'guest_experience'
  if (name === TEAMS.centralOps) return 'central_ops'
  if (name === TEAMS.finOps) return 'finops'
  return /cleaning partner/i.test(description) ? 'cleaning_partner' : null
}

const KEY_BOX_CODE = /key ?box[^.\n]{0,40}?code\s+(\d{4,})/i
/** A network name has a digit or a hyphen in it ("KB12-5G"), which keeps "wifi very slow" out. */
const WIFI_NETWORK = /(?:wlan|wifi|network)(?:\s+name)?[:\s]+\**((?=[\w-]*[\d-])[A-Za-z0-9][\w-]{3,})/i

export function buildBrain(sources: BrainSources): Brain {
  const nodes = new Map<string, BrainNode>()
  const edges: BrainEdge[] = []
  const linked = new Set<string>()
  const claims: Claim[] = []

  function add(node: Omit<BrainNode, 'text' | 'topics'> & { text: string; topics?: TopicId[] }): BrainNode {
    // Titles are hidden too: findings quote them. Topics are read before hiding, they need the words only.
    const made: BrainNode = { ...node, label: hideSecrets(node.label), text: clip(hideSecrets(node.text), TEXT_MAX), topics: node.topics ?? topicsIn(node.label, node.text) }
    nodes.set(made.id, made)
    return made
  }

  /**
   * Links two nodes. False, and no link, when the record points at something
   * that is not in the data, or at something the ontology does not allow for
   * this kind of link (a team inside a team): real records are messy, and one
   * odd row must not cost the whole brain.
   */
  function link(from: string, rel: RelationId, to: string): boolean {
    const a = nodes.get(from)
    const b = nodes.get(to)
    if (!a || !b) return false
    if (!relationAllows(rel, a.class, b.class)) return false
    const key = `${from}|${rel}|${to}`
    if (!linked.has(key)) {
      linked.add(key)
      edges.push({ from, rel, to })
    }
    return true
  }

  /** What a text states about a place, read before codes are hidden. Only compared, never shown. */
  function claim(nodeId: string, placeIds: string[], rawText: string) {
    const keyBox = rawText.match(KEY_BOX_CODE)?.[1]
    const network = rawText.match(WIFI_NETWORK)?.[1]
    for (const placeId of placeIds) {
      if (keyBox) claims.push({ nodeId, placeId, what: 'key_box_code', value: keyBox })
      if (network) claims.push({ nodeId, placeId, what: 'wifi_network', value: network })
    }
  }

  // --- Places: city → property → building → unit -----------------------------
  const byPms = new Map<string, string>()
  const propertyRows = [...sources.properties].sort((a, b) => a.pms_id.localeCompare(b.pms_id))
  for (const row of propertyRows) {
    const doc = obj(row.doc)
    const layer = row.layer === 'city' ? 'city' : row.layer === 'building' ? 'building' : 'property'
    const parent = row.parent_pms_id ? nodes.get(byPms.get(row.parent_pms_id) ?? '') : undefined
    const notes = str(obj(doc.operationalInfo).notes)
    const label =
      layer === 'city'
        ? str(doc.city) === 'Wien'
          ? 'Vienna'
          : str(doc.city) || row.resource_id
        : layer === 'property'
          ? str(obj(doc.profile).name) || row.resource_id
          : `${parent?.label ?? 'Building'} ${/^front building/i.test(notes) ? 'front building' : /^back building/i.test(notes) ? 'back building' : 'building'}`
    add({ id: row.resource_id, class: layer, label, text: str(obj(doc.profile).headline), at: null, source: { table: 'properties', id: row.resource_id }, topics: [] })
    byPms.set(row.pms_id, row.resource_id)
    if (parent) link(row.resource_id, 'part_of', parent.id)
  }
  for (const row of sources.units) {
    const profile = obj(obj(row.doc).profile)
    add({ id: row.resource_id, class: 'unit', label: row.name, text: sentence(str(profile.headline), str(profile.locationInBuilding)), at: null, source: { table: 'units', id: row.resource_id }, topics: [] })
    byPms.set(row.pms_id, row.resource_id)
    link(row.resource_id, 'part_of', byPms.get(row.parent_pms_id) ?? '')
  }

  // --- Place facts and equipment ---------------------------------------------
  function factsOf(placeId: string, table: 'properties' | 'units', doc: Record<string, unknown>) {
    const profile = obj(doc.profile)
    const technical = obj(profile.technical)
    const facilities = obj(profile.facilities)
    const wifi = obj(profile.wifiDetails)
    const info = obj(doc.operationalInfo)
    const houseRules = obj(doc.houseRules)
    const fact = (field: string, label: string, text: string) => {
      if (!text) return
      const id = `${placeId}#${field}`
      add({ id, class: 'fact', label, text, at: null, source: { table, id: placeId, field } })
      link(id, 'about', placeId)
      claim(id, [placeId], text)
    }
    fact('notes', 'Team notes', str(info.notes))
    fact('heating', 'Heating and hot water', sentence(str(technical.heating), str(technical.boiler) && `Hot water: ${str(technical.boiler)}`))
    // The password is left out: a guest gets it in the check-in guide, the brain only needs the network.
    fact('wifi', 'Wifi', str(wifi.ssid) && sentence(`Network ${str(wifi.ssid)}`, str(wifi.routerLocation) && `Router: ${str(wifi.routerLocation)}`, str(wifi.instructions)))
    fact('laundry', 'Laundry', str(facilities.laundry))
    fact('parking', 'Parking', str(facilities.parking))
    if (table === 'units' && typeof doc.maxPetsAllowed === 'number') {
      fact('pets', 'Pets', doc.maxPetsAllowed === 0 ? 'No pets allowed.' : `Up to ${doc.maxPetsAllowed} ${doc.maxPetsAllowed === 1 ? 'pet' : 'pets'} allowed.`)
    }
    const checkOut = arr(houseRules.checkOutInstructions).map((i) => sentence(str(obj(i).description)))
    fact('check_out', 'Check-out', str(houseRules.checkOutTime) && sentence(`Check-out by ${str(houseRules.checkOutTime)}`, ...checkOut))
    arr(info.faqs).forEach((faq, i) => fact(`faq:${i}`, str(obj(faq).title) || 'FAQ', str(obj(faq).description)))
  }
  for (const row of propertyRows) factsOf(row.resource_id, 'properties', obj(row.doc))
  for (const row of sources.units) {
    const doc = obj(row.doc)
    factsOf(row.resource_id, 'units', doc)
    for (const item of arr(doc.equipmentAndAmenities).map(obj)) {
      const id = str(item.resourceId)
      if (!id || item.suppressed === true) continue
      const text = sentence([str(item.brand), str(item.model)].filter(Boolean).join(' '), str(item.location), str(item.statusNote), str(item.notes))
      add({ id, class: 'equipment', label: str(item.name) || id, text, at: germanDates(text).sort().at(-1) ?? null, source: { table: 'units', id: row.resource_id, field: 'equipmentAndAmenities' }, status: str(item.status) || 'operational' })
      link(row.resource_id, 'has', id)
    }
  }

  // --- People, teams, outside companies, owners ------------------------------
  const cityByName = new Map(propertyRows.filter((r) => r.layer === 'city').map((r) => [str(obj(r.doc).city), r.resource_id]))
  const teamKinds = new Map<string, TeamKind>()
  const personByName = new Map<string, string>()
  const PERSON_CLASS = { Team: 'team', Employee: 'person', Cleaner: 'person', Technician: 'partner', Owner: 'owner' } as const
  for (const row of sources.people) {
    const cls = PERSON_CLASS[row.type as keyof typeof PERSON_CLASS]
    if (!cls || row.status !== 'active') continue // Auto-reply and System are not people
    const doc = obj(row.doc)
    const attributes = obj(doc.attributes)
    const languages = arr(attributes.languages).map(str).filter(Boolean)
    add({
      id: row.id,
      class: cls,
      label: cls === 'team' ? teamLabel(row.name) : row.name,
      text: sentence(str(doc.description), str(attributes.availability), languages.length > 0 && `Speaks ${languages.join(', ')}`),
      at: null,
      source: { table: 'people', id: row.id },
      // A technician's topics come from what the company does; nobody else is "about" a topic.
      topics: cls === 'partner' ? topicsIn('', str(doc.description)) : [],
    })
    personByName.set(norm(row.name), row.id)
    if (cls === 'team') {
      const kind = teamKindOf(row.name, str(doc.description))
      if (kind) teamKinds.set(row.id, kind)
    }
    if (cls === 'team' || cls === 'partner') link(row.id, 'serves', cityByName.get(str(attributes.city)) ?? '')
  }
  for (const row of sources.people) if (row.parent_id) link(row.id, 'member_of', row.parent_id)

  /** A person or company named in plain text, e.g. a job's assignee or an email's sender. */
  const named = (name: string): string | undefined => {
    const wanted = norm(name)
    if (!wanted) return undefined
    const exact = personByName.get(wanted)
    if (exact) return exact
    for (const [known, id] of personByName) if (wanted.includes(known) || known.includes(wanted)) return id
    return undefined
  }

  // Owners and building managements, from the places' contacts.
  const actorByEmail = new Map<string, string>()
  const contactsOf = (placeId: string, doc: Record<string, unknown>) => {
    for (const contact of arr(doc.pointOfContacts).map(obj)) {
      const name = [str(contact.firstName), str(contact.lastName)].filter(Boolean).join(' ')
      const email = str(contact.email).toLowerCase()
      if (contact.type === 'owner') {
        const owner = named(name)
        if (owner && nodes.get(owner)?.class === 'owner') {
          link(owner, 'owns', placeId)
          if (email) actorByEmail.set(email, owner)
        }
      } else if (contact.type === 'property_manager_external' && name) {
        const id = `bm:${email || norm(name)}`
        if (!nodes.has(id)) {
          add({ id, class: 'building_management', label: name, text: sentence(`Building management (Hausverwaltung) of ${nodes.get(placeId)?.label}`, 'Runs the common parts of the building. Not Arbio and not the owner'), at: null, source: { table: placeId.startsWith('unt-') ? 'units' : 'properties', id: placeId, field: 'pointOfContacts' }, topics: [] })
        }
        link(id, 'manages', placeId)
        if (email) actorByEmail.set(email, id)
      }
    }
  }
  for (const row of propertyRows) contactsOf(row.resource_id, obj(row.doc))
  for (const row of sources.units) contactsOf(row.resource_id, obj(row.doc))

  // --- Knowledge entries -----------------------------------------------------
  for (const row of sources.knowledge) {
    const doc = obj(row.doc)
    const revision = obj(doc.latestRevision)
    const body = plain(str(revision.bodyMarkdown))
    const tags = arr(revision.tags).map(str).join(' ')
    add({ id: row.resource_id, class: 'note', label: row.title, text: body, at: str(revision.createdAt) || null, source: { table: 'knowledge', id: row.resource_id }, status: row.status, topics: topicsIn(`${row.title} ${tags}`, body), ...(row.status !== 'published' || !row.ai_eligible ? { staffOnly: true as const } : {}) })
    const places = arr(doc.links)
      .map(obj)
      .filter((l) => l.linkMode !== 'exclude')
      .map((l) => str(l.resourceId))
      .filter((placeId) => link(row.resource_id, 'about', placeId))
    link(row.resource_id, 'written_by', str(revision.createdBy))
    claim(row.resource_id, places, body)
  }

  // --- Past jobs from the cleaning and repair plan ---------------------------
  for (const row of sources.cleaningAndRepairs) {
    const doc = obj(row.doc)
    const notes = str(doc.notes)
    // Repairs always; of the cleanings only the ones somebody wrote a note on (a routine departure clean says nothing).
    if (row.department !== 'maintenance' && !notes) continue
    const id = `job:${row.job_id}`
    add({ id, class: 'history', label: str(doc.name) || `Job ${row.job_id}`, text: notes, at: str(doc.finishedAt) || row.scheduled_date, source: { table: 'cleaning_and_repairs', id: String(row.job_id) }, status: row.status })
    link(id, 'about', row.unit_resource_id)
    for (const assignee of arr(doc.assignees)) link(id, 'done_by', named(str(assignee)) ?? '')
    claim(id, [row.unit_resource_id], `${str(doc.name)}. ${notes}`)
  }
  // An outside company is also about the topics of the work it did for Arbio.
  for (const edge of edges) {
    if (edge.rel !== 'done_by') continue
    const company = nodes.get(edge.to)
    const topic = nodes.get(edge.from)?.topics[0]
    if (company?.class === 'partner' && topic && !company.topics.includes(topic)) company.topics.push(topic)
  }

  // --- The ops mailbox: only emails that name one of Arbio's places ----------
  const placeNamed = placeResolver(sources)
  for (const row of sources.emails) {
    const doc = obj(row.doc)
    const body = str(doc.body)
    const placeId = placeNamed(`${row.subject}\n${body}`)
    if (!placeId) continue
    const id = `email:${row.id}`
    const from = obj(doc.from)
    const dates = germanDates(`${row.subject} ${body}`).sort()
    add({ id, class: 'notice', label: row.subject, text: body.replace(/\n{2,}/g, '\n'), at: row.received_at, source: { table: 'emails', id: row.id }, effectiveOn: dates.at(-1) })
    link(id, 'about', placeId)
    link(id, 'sent_by', actorByEmail.get(str(from.email).toLowerCase()) ?? named(str(from.name)) ?? '')
  }

  // --- Rules and workflows ---------------------------------------------------
  const RULE_TOPIC: Record<string, TopicId | undefined> = { access: 'access', cleaning: 'cleaning', compensation: 'money', stay: 'stay', move: 'stay' }
  for (const rule of sources.rules) {
    const found = topicsIn(rule.title, `${rule.applies_when} ${rule.agent_does}`)
    const fromCategory = RULE_TOPIC[rule.category]
    add({ id: `rule:${rule.id}`, class: 'rule', label: rule.title, text: sentence(`When ${rule.applies_when}`, rule.agent_does), at: null, source: { table: 'rules', id: rule.id }, status: rule.status, topics: fromCategory ? [fromCategory, ...found.filter((t) => t !== fromCategory)] : found })
  }
  for (const workflow of sources.workflows ?? []) {
    const id = `workflow:${workflow.id}`
    const rule = workflow.rule_id ? nodes.get(`rule:${workflow.rule_id}`) : undefined
    add({ id, class: 'workflow', label: workflow.name, text: rule ? `Runs the rule "${rule.label}" as steps.` : '', at: null, source: { table: 'workflows', id: workflow.id }, status: workflow.live_version_id ? 'published' : 'draft', topics: rule ? rule.topics : topicsIn(workflow.name) })
    if (rule) link(rule.id, 'runs_as', id)
  }

  // --- Topics: only the ones something is about ------------------------------
  const used = new Set<TopicId>()
  for (const node of nodes.values()) for (const topic of node.topics.slice(0, TOPICS_PER_NODE)) used.add(topic)
  for (const topic of TOPIC_IDS) {
    if (!used.has(topic)) continue
    add({ id: `topic:${topic}`, class: 'topic', label: TOPICS[topic].label, text: '', at: null, source: { table: 'ontology', id: topic }, topics: [] })
  }
  for (const node of [...nodes.values()]) {
    if (node.class === 'topic') continue
    for (const topic of node.topics.slice(0, TOPICS_PER_NODE)) link(node.id, 'on_topic', `topic:${topic}`)
  }
  for (const [teamId, kind] of teamKinds) {
    for (const topic of used) if ((TOPICS[topic].teams as readonly TeamKind[]).includes(kind)) link(teamId, 'handles', `topic:${topic}`)
  }

  // --- Compare the sources ---------------------------------------------------
  const { findings, inferred } = findingsOf({ nodes: nodes.values(), edges }, claims, { reservations: sources.reservations, today: sources.today })
  for (const edge of inferred) link(edge.from, edge.rel, edge.to)

  return { nodes: [...nodes.values()], edges, findings }
}

/**
 * Finds the place an email means. Emails are not linked by id: they name a
 * street, a house ("Vorderhaus", "HH"), a floor ("3. OG") or a flat ("Top 12")
 * in plain text. Answers the most specific place it can tell, or null.
 */
function placeResolver(sources: BrainSources) {
  const properties = sources.properties
    .filter((r) => r.layer === 'property')
    .map((r) => {
      const profile = obj(obj(r.doc).profile)
      const address = obj(profile.address)
      return { id: r.resource_id, pmsId: r.pms_id, names: [norm(`${str(address.street)} ${str(address.houseNumber)}`), norm(str(profile.name))].filter(Boolean) }
    })
  const buildings = sources.properties
    .filter((r) => r.layer === 'building')
    .map((r) => ({ id: r.resource_id, pmsId: r.pms_id, parent: r.parent_pms_id, notes: str(obj(obj(r.doc).operationalInfo).notes) }))
  const units = sources.units.map((r) => {
    const profile = obj(obj(r.doc).profile)
    return { id: r.resource_id, parent: r.parent_pms_id, name: norm(r.name), number: norm(str(profile.unitNumber)).replace(/^top /, ''), floor: str(profile.floor) }
  })

  return (text: string): string | null => {
    const t = ` ${norm(text)} `
    const byName = units.find((u) => u.name && t.includes(` ${u.name} `))
    if (byName) return byName.id
    const property = properties.find((p) => p.names.some((name) => t.includes(` ${name} `)))
    if (!property) return null

    const houses = buildings.filter((b) => b.parent === property.pmsId)
    const house = / (vorderhaus|front building|vh) /.test(t)
      ? houses.find((b) => /^front building/i.test(b.notes))
      : / (hinterhaus|back building|hh) /.test(t)
        ? houses.find((b) => /^back building/i.test(b.notes))
        : houses.length === 1
          ? houses[0]
          : undefined
    const inScope = units.filter((u) => (house ? u.parent === house.pmsId : houses.some((b) => b.pmsId === u.parent)))

    for (const [, number] of t.matchAll(/ (?:top|flat|whg|wohnung|apartment) (\d+(?: \d+)?)(?= )/g)) {
      const unit = inScope.find((u) => u.number === number)
      if (unit) return unit.id
    }
    const floor = t.match(/ (\d+) og /)?.[1]
    if (floor && house) {
      const onFloor = inScope.filter((u) => u.floor === floor)
      if (onFloor.length === 1) return onFloor[0].id
    }
    // "Vorderhaus" names the house; a street alone names the property, also when it has one building.
    const houseNamed = / (vorderhaus|front building|vh|hinterhaus|back building|hh) /.test(t)
    return houseNamed && house ? house.id : property.id
  }
}
