// What needs checking: the brain compares its sources. The data is messy on
// purpose (and in real life): the same fact is stored in several places, notes
// go out of date, a repair changes what a note says. Four checks, each a rule
// over the graph, none of them specific to one unit:
//
//   double_booking     two paid current bookings hold the same unit on overlapping nights (HOW_WE_WORK §10)
//   disagrees          two sources state different values for the same thing at one place
//   out_of_date        a knowledge entry is older than a job, an email or a replaced device
//                      at the same place, on the same topic
//   not_working        equipment that is not operational, and who still promises it
//   keeps_coming_back  a problem the sources say has returned, or that was repaired in
//                      more than one episode
import { addDays, channelName, doubleBookings, findClashes, type CalendarBooking } from '../../calendar/index.ts'
import type { BrainEdge, BrainNode, BrainSources, Finding } from './model.ts'
import { TOPICS, isA, type TopicId } from './ontology.ts'
import { day, isAfter, obj, str } from './text.ts'
import { walk } from './walk.ts'

/** A value a source states about a place. Compared across sources; a code is never shown. */
export type Claim = { nodeId: string; placeId: string; what: 'key_box_code' | 'wifi_network'; value: string }

const CLAIM_WORDS = { key_box_code: 'key box codes', wifi_network: 'wifi network names' } as const
const STATUS_WORDS: Record<string, string> = { out_of_order: 'out of order', maintenance: 'in maintenance', not_available: 'not available', to_be_replaced: 'to be replaced' }
/** How Arbio's notes and the building managements' emails say that something happened before. */
const RETURNED = /came back|several times|complained twice|third complaint|dritte beschwerde|\berneut\b/i
const EPISODE_GAP_DAYS = 14
const SHORT_DATE = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })
const shortDate = (date: string) => SHORT_DATE.format(new Date(`${date}T12:00:00Z`))

const quoted = (node: BrainNode) => (node.class === 'fact' ? `the unit's ${node.label.toLowerCase()}` : `"${node.label}"`)
const dated = (node: BrainNode) => (node.at ? `${quoted(node)} (${day(node.at)})` : quoted(node))
const daysBetween = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000

const toCalendarBooking = (row: NonNullable<BrainSources['reservations']>[number]): CalendarBooking => {
  const doc = obj(row.doc)
  return {
    reservationId: row.resource_id,
    unitId: row.unit_resource_id,
    guestName: row.guest_full_name,
    channel: row.channel_name,
    arrival: row.arrival_date,
    departure: row.departure_date,
    lifecycleState: row.lifecycle_state,
    paymentState: row.payment_state,
    createdAt: str(doc.reservationCreatedAt) || null,
    guests: 1,
    nightlyRate: 0,
    totalPaid: 0,
  }
}

export function findingsOf(
  graph: { nodes: Iterable<BrainNode>; edges: BrainEdge[] },
  claims: Claim[],
  bookings?: { reservations?: BrainSources['reservations']; today?: string },
): { findings: Finding[]; inferred: BrainEdge[] } {
  const nodes = [...graph.nodes]
  const at = walk({ nodes, edges: graph.edges })
  const findings: Finding[] = []
  const inferred: BrainEdge[] = []

  // --- double_booking --------------------------------------------------------
  if (bookings?.reservations?.length) {
    const list = bookings.reservations.map(toCalendarBooking)
    const today = bookings.today ?? '0000-01-01'
    const clashes = findClashes(list, today)
    const paid = bookings.today ? doubleBookings(clashes, bookings.today) : clashes.filter((c) => c.bothPaid)
    for (const clash of paid) {
      const place = at.node(clash.unitId)
      if (!place) continue
      const [first, second] = clash.bookings
      const earlierArrival = first.arrival < second.arrival ? first.arrival : second.arrival
      // Check-in guide is sent automatically two days before arrival (GLOSSARY.md).
      const guideDay = addDays(earlierArrival, -2)
      findings.push({
        id: `double_booking:${clash.unitId}:${first.reservationId}:${second.reservationId}`,
        kind: 'double_booking',
        title: `Double booking in ${place.label} (${shortDate(clash.nights.from)} to ${shortDate(clash.nights.to)})`,
        why: `${first.guestName} (${channelName(first.channel)}, ${shortDate(first.arrival)}–${shortDate(first.departure)}) and ${second.guestName} (${channelName(second.channel)}, ${shortDate(second.arrival)}–${shortDate(second.departure)}) both paid. ${clash.moves.guestName} moves (booked last). Automatic check-in guide goes out ${shortDate(guideDay)} — hold a replacement in Central Ops first.`,
        placeId: clash.unitId,
        topic: 'stay',
        nodeIds: [clash.unitId],
        staffOnly: true,
      })
    }
  }

  // --- disagrees -------------------------------------------------------------
  const claimed = new Map<string, Claim[]>()
  for (const c of claims) claimed.set(`${c.placeId}|${c.what}`, [...(claimed.get(`${c.placeId}|${c.what}`) ?? []), c])
  for (const [key, group] of claimed) {
    const values = [...new Set(group.map((c) => c.value))]
    if (values.length < 2) continue
    const { placeId, what } = group[0]
    const place = at.node(placeId)
    // The value fewer sources state is the one to check first; on a tie, the older source.
    const count = (value: string) => group.filter((c) => c.value === value).length
    const sources = group
      .map((c) => ({ claim: c, node: at.node(c.nodeId)! }))
      .sort((a, b) => count(a.claim.value) - count(b.claim.value) || (a.node.at ?? '').localeCompare(b.node.at ?? ''))
    const says = (s: (typeof sources)[number]) => (what === 'key_box_code' ? dated(s.node) : `${dated(s.node)} says ${s.claim.value}`)
    findings.push({
      id: `disagrees:${key}`,
      kind: 'disagrees',
      title: `Two ${CLAIM_WORDS[what]} for ${place?.label ?? 'this place'}`,
      why:
        what === 'key_box_code'
          ? `${sources.map(says).join(' and ')} give different codes. Check which one opens the key box before a guest needs it.`
          : `${sources.map(says).join('; ')}.`,
      placeId,
      topic: what === 'key_box_code' ? 'access' : 'wifi',
      nodeIds: sources.map((s) => s.node.id),
    })
    for (const other of sources.slice(1)) {
      if (other.claim.value !== sources[0].claim.value) inferred.push({ from: sources[0].node.id, rel: 'disagrees_with', to: other.node.id })
    }
  }

  // --- out_of_date -----------------------------------------------------------
  // An email only counts when it announces a change from a day on ("ab 01.12.2026"); a quote or a complaint changes no fact.
  const newerKinds = nodes.filter((n) => (n.class === 'history' || n.class === 'equipment' || (n.class === 'notice' && n.effectiveOn)) && n.at && n.topics[0])
  for (const note of nodes) {
    if (note.class !== 'note' || !note.at || !note.topics[0]) continue
    const places = at.placesOf(note.id)
    const newer = newerKinds
      .filter((n) => n.topics[0] === note.topics[0] && isAfter(n.at!, note.at!) && at.placesOf(n.id).some((p) => places.includes(p)))
      .sort((a, b) => b.at!.localeCompare(a.at!))
    if (newer.length === 0) continue
    const place = at.placesOf(newer[0].id).find((p) => places.includes(p))!
    findings.push({
      id: `out_of_date:${note.id}`,
      kind: 'out_of_date',
      title: `"${note.label}" may be out of date`,
      why: `Written ${day(note.at)}. Newer on ${TOPICS[note.topics[0]].label.toLowerCase()} at ${place.label}: ${newer.map(dated).join(', ')}.`,
      placeId: place.id,
      topic: note.topics[0],
      nodeIds: [note.id, ...newer.map((n) => n.id)],
    })
    for (const n of newer) inferred.push({ from: n.id, rel: 'newer_than', to: note.id })
  }

  // --- not_working -----------------------------------------------------------
  for (const item of nodes) {
    if (item.class !== 'equipment' || !item.status || item.status === 'operational') continue
    const unit = at.into(item.id, 'has')[0]
    if (!unit) continue
    // A place fact of the unit that names the item without a "no": the listing still promises it.
    const name = item.label.toLowerCase()
    const promises = at
      .into(unit.id, 'about')
      .filter((n) => n.class === 'fact' && n.source.field !== 'notes' && n.text.toLowerCase().includes(name) && !/^no\b/i.test(n.text))
    findings.push({
      id: `not_working:${item.id}`,
      kind: 'not_working',
      title: `${item.label} in ${unit.label} is ${STATUS_WORDS[item.status] ?? item.status.replaceAll('_', ' ')}`,
      why: [item.text, ...promises.map((p) => `${quoted(p)[0].toUpperCase()}${quoted(p).slice(1)} still says: "${p.text}"`)].filter(Boolean).join(' '),
      placeId: unit.id,
      topic: item.topics[0] ?? null,
      nodeIds: [item.id, ...promises.map((p) => p.id)],
    })
    for (const p of promises) inferred.push({ from: p.id, rel: 'disagrees_with', to: item.id })
  }

  // --- keeps_coming_back -----------------------------------------------------
  const about = new Map<string, BrainNode[]>()
  for (const node of nodes) {
    if (!isA(node.class, 'knowledge') || !node.topics[0]) continue
    for (const place of at.placesOf(node.id)) {
      const key = `${place.id}|${node.topics[0]}`
      about.set(key, [...(about.get(key) ?? []), node])
    }
  }
  for (const [key, group] of about) {
    const [placeId, topic] = key.split('|') as [string, TopicId]
    const place = at.node(placeId)
    if (place?.class !== 'unit') continue
    const said = group.filter((n) => RETURNED.test(n.text))
    // Only work that was done counts as an episode: a job planned for next month is the same problem, not a new one.
    const jobDays = group.filter((n) => n.class === 'history' && n.at && n.status === 'finished').map((n) => n.at!).sort()
    const episodes = jobDays.filter((d, i) => i === 0 || daysBetween(d, jobDays[i - 1]) > EPISODE_GAP_DAYS).length
    if (said.length === 0 && episodes < 2) continue
    const jobs = group.filter((n) => n.class === 'history')
    findings.push({
      id: `keeps_coming_back:${key}`,
      kind: 'keeps_coming_back',
      title: `${TOPICS[topic].label} keeps coming back in ${place.label}`,
      why: [
        said.length > 0 && `${said.map(dated).join(' and ')} say it happened before.`,
        jobs.length > 0 && `${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'} so far: ${jobs.map(dated).join(', ')}.`,
        'Do not treat it as a first report.',
      ]
        .filter(Boolean)
        .join(' '),
      placeId,
      topic,
      nodeIds: [...new Set([...said, ...jobs])].map((n) => n.id),
    })
  }

  const ORDER = { double_booking: 0, disagrees: 1, out_of_date: 2, not_working: 3, keeps_coming_back: 4 } as const
  findings.sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.title.localeCompare(b.title))
  return { findings, inferred }
}
