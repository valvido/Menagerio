// The ontology of the Playbook's brain: which kinds of things Arbio knows
// about (classes), how they may be linked (relations, each with the classes
// allowed at its two ends) and the topics a guest problem can be about.
// Every node and every link of the brain is checked against it, so the graph
// only ever says things the ontology allows. Words follow GLOSSARY.md.

export type ClassDef = { label: string; plural: string; parent: ClassId | null }

/** `parent` reads "is a": a unit is a place, a knowledge entry is knowledge. */
export const CLASSES = {
  place: { label: 'Place', plural: 'Places', parent: null },
  city: { label: 'City', plural: 'Cities', parent: 'place' },
  property: { label: 'Property', plural: 'Properties', parent: 'place' },
  building: { label: 'Building', plural: 'Buildings', parent: 'place' },
  unit: { label: 'Unit', plural: 'Units', parent: 'place' },

  equipment: { label: 'Equipment', plural: 'Equipment', parent: null },

  knowledge: { label: 'Knowledge', plural: 'Knowledge', parent: null },
  /** A field of the unit, building, property or city data: heating, wifi, the team's notes. */
  fact: { label: 'Place fact', plural: 'Place facts', parent: 'knowledge' },
  /** A note written by Arbio's team. */
  note: { label: 'Knowledge entry', plural: 'Knowledge entries', parent: 'knowledge' },
  /** A finished or planned job from the cleaning and repair plan. */
  history: { label: 'Past job', plural: 'Past jobs', parent: 'knowledge' },
  /** Something an email to the ops mailbox announces. */
  notice: { label: 'From the mailbox', plural: 'From the mailbox', parent: 'knowledge' },

  guidance: { label: 'Guidance', plural: 'Guidance', parent: null },
  rule: { label: 'Rule', plural: 'Rules', parent: 'guidance' },
  workflow: { label: 'Workflow', plural: 'Workflows', parent: 'guidance' },

  topic: { label: 'Topic', plural: 'Topics', parent: null },

  actor: { label: 'Who', plural: 'People and teams', parent: null },
  team: { label: 'Team', plural: 'Teams', parent: 'actor' },
  person: { label: 'Colleague', plural: 'Colleagues', parent: 'actor' },
  partner: { label: 'Outside company', plural: 'Outside companies', parent: 'actor' },
  owner: { label: 'Owner', plural: 'Owners', parent: 'actor' },
  building_management: { label: 'Building management', plural: 'Building managements', parent: 'actor' },
} as const satisfies Record<string, { label: string; plural: string; parent: string | null }>

export type ClassId = keyof typeof CLASSES

/** The top of a class's "is a" chain: unit → place. Used to group and colour. */
export function rootOf(cls: ClassId): ClassId {
  let at: ClassId = cls
  for (;;) {
    const parent: ClassId | null = CLASSES[at].parent
    if (!parent) return at
    at = parent
  }
}

/** Whether `cls` is `ancestor` or one of its kinds: isA('unit', 'place'). */
export function isA(cls: ClassId, ancestor: ClassId): boolean {
  let at: ClassId | null = cls
  while (at) {
    if (at === ancestor) return true
    at = CLASSES[at].parent
  }
  return false
}

/**
 * A link's kind, with the classes allowed at each end. `inferred`: the brain
 * works it out by comparing sources, no record states it.
 */
export const RELATIONS = {
  part_of: { label: 'is part of', from: ['place'], to: ['place'] },
  has: { label: 'has', from: ['unit'], to: ['equipment'] },
  about: { label: 'is about', from: ['knowledge'], to: ['place', 'equipment'] },
  on_topic: { label: 'is on', from: ['knowledge', 'equipment', 'guidance', 'partner'], to: ['topic'] },
  written_by: { label: 'written by', from: ['note'], to: ['person'] },
  /** Usually a colleague or an outside company, but a cleaning team or the owner does jobs too. */
  done_by: { label: 'done by', from: ['history'], to: ['actor'] },
  sent_by: { label: 'sent by', from: ['notice'], to: ['actor'] },
  member_of: { label: 'works in', from: ['person'], to: ['team'] },
  serves: { label: 'works in', from: ['team', 'partner'], to: ['city'] },
  owns: { label: 'owns', from: ['owner'], to: ['place'] },
  manages: { label: 'runs the building of', from: ['building_management'], to: ['place'] },
  handles: { label: 'handles', from: ['team'], to: ['topic'] },
  runs_as: { label: 'runs as', from: ['rule'], to: ['workflow'] },
  newer_than: { label: 'is newer than', from: ['knowledge', 'equipment'], to: ['note'], inferred: true },
  disagrees_with: { label: 'disagrees with', from: ['knowledge', 'equipment'], to: ['knowledge', 'equipment'], inferred: true },
} as const satisfies Record<string, { label: string; from: readonly ClassId[]; to: readonly ClassId[]; inferred?: boolean }>

export type RelationId = keyof typeof RELATIONS

/** Whether the ontology allows a link of this kind between the two classes. */
export function relationAllows(rel: RelationId, from: ClassId, to: ClassId): boolean {
  const def: { from: readonly ClassId[]; to: readonly ClassId[] } = RELATIONS[rel]
  return def.from.some((c) => isA(from, c)) && def.to.some((c) => isA(to, c))
}

export function isInferred(rel: RelationId): boolean {
  return 'inferred' in RELATIONS[rel]
}

/** The kinds of team that take part in a topic (HOW_WE_WORK.md). */
export type TeamKind = 'guest_communication' | 'property_management' | 'guest_experience' | 'central_ops' | 'finops' | 'cleaning_partner'

/**
 * What a guest problem or a piece of knowledge can be about. `words` are what
 * Arbio's notes, jobs and emails call it, in English and German; a trailing
 * `*` matches any ending (ventilat* → ventilate, ventilation).
 */
export const TOPICS = {
  heating: {
    label: 'Heating and hot water',
    words: ['heating', 'heizung', 'heater*', 'boiler*', 'gastherme', 'therme', 'hot water', 'warmwasser', 'radiator*', 'f.28', 'zentralheizung'],
    teams: ['property_management', 'guest_communication'],
  },
  wifi: {
    label: 'Internet',
    words: ['wifi', 'wlan', 'internet', 'router', 'fritz!box', 'vodafone', 'network'],
    teams: ['guest_communication', 'property_management'],
  },
  access: {
    label: 'Getting in',
    words: ['door', 'doors', 'lock', 'smart lock', 'keypad', 'key box', 'keybox', 'key boxes', 'keys', 'key', 'türcode', 'haustür', 'gate', 'code', 'door code', 'schlüssel', 'arrival', 'batteries'],
    teams: ['guest_communication', 'property_management'],
  },
  mould: {
    label: 'Mould and damp',
    words: ['mould', 'mold', 'schimmel', 'damp', 'dehumidifier', 'ventilat*'],
    teams: ['property_management', 'guest_experience'],
  },
  cleaning: {
    label: 'Cleaning',
    words: ['cleaning', 'cleaner', 'departure clean', 'towel*', 'linen', 'reinigung'],
    teams: ['cleaning_partner', 'guest_communication'],
  },
  appliances: {
    label: 'Appliances',
    words: ['washing machine', 'waschmaschine', 'dryer', 'dishwasher', 'appliance*', 'drum', 'air conditioning'],
    teams: ['property_management'],
  },
  noise: {
    label: 'Noise and neighbours',
    words: ['noise', 'loud', 'lärm*', 'quiet', 'ruhezeit*', 'party', 'complain*', 'beschwerde*', 'neighbour*', 'hausordnung'],
    teams: ['property_management', 'guest_communication'],
  },
  pets: {
    label: 'Pets',
    words: ['pet', 'pets', 'dog', 'dogs', 'hund', 'cat'],
    teams: ['guest_communication'],
  },
  parking: {
    label: 'Parking',
    words: ['parking', 'garage', 'car', 'parkplatz'],
    teams: ['guest_communication'],
  },
  plumbing: {
    label: 'Water and drains',
    words: ['drain*', 'shower', 'tap', 'toilet', 'leak*', 'plumb*', 'water pressure'],
    teams: ['property_management'],
  },
  pests: {
    label: 'Pests',
    words: ['bed bug*', 'pest', 'pest control', 'schädling*', 'bugs', 'bites'],
    teams: ['property_management'],
  },
  safety: {
    label: 'Safety',
    words: ['smoke detector*', 'rauchmelder', 'gas smell', 'fire', 'emergency'],
    teams: ['property_management', 'guest_communication'],
  },
  items: {
    label: 'Items on request',
    words: ['cot', 'travel cot', 'baby cot', 'high chair', 'luggage'],
    teams: ['guest_communication', 'cleaning_partner'],
  },
  stay: {
    label: 'Stay changes',
    words: ['check-out', 'check out', 'checkout', 'early check-in', 'late arrival', 'extend*', 'extension', 'stay longer', 'relocat*'],
    teams: ['guest_communication', 'central_ops'],
  },
  money: {
    label: 'Compensation and payments',
    words: ['refund*', 'compensation', 'payment*', 'deposit', 'fee'],
    teams: ['guest_experience', 'finops'],
  },
  local: {
    label: 'Around the city',
    words: ['shops', 'sunday*', 'sonntag', 'supermarket*', 'supermärkte', 'pharmac*', 'apotheke', 'feiertage', 'public holidays'],
    teams: ['guest_communication'],
  },
} as const satisfies Record<string, { label: string; words: readonly string[]; teams: readonly TeamKind[] }>

export type TopicId = keyof typeof TOPICS
export const TOPIC_IDS = Object.keys(TOPICS) as TopicId[]

const LETTER = String.raw`[\p{L}\p{N}]`
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)

const MATCHERS: [TopicId, RegExp][] = TOPIC_IDS.map((id) => {
  const words = (TOPICS[id].words as readonly string[]).map((w) => (w.endsWith('*') ? `${escape(w.slice(0, -1))}${LETTER}*` : `${escape(w)}(?!${LETTER})`))
  return [id, new RegExp(`(?<!${LETTER})(?:${words.join('|')})`, 'giu')]
})

/**
 * The topics a text is about, the one it is mostly about first. A word in the
 * title counts three times: "Kanalblick: garage" is about parking, even if
 * its text also mentions a gate. Empty when no topic's words appear.
 */
export function topicsIn(title: string, text = ''): TopicId[] {
  const scored: [TopicId, number][] = []
  for (const [id, pattern] of MATCHERS) {
    const score = (title.match(pattern)?.length ?? 0) * 3 + (text.match(pattern)?.length ?? 0)
    if (score > 0) scored.push([id, score])
  }
  // Array.sort is stable: equal scores keep the order of TOPICS.
  return scored.sort((a, b) => b[1] - a[1]).map(([id]) => id)
}
