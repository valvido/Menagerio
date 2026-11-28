// What the agent knows about the place a case is at: the Playbook's brain,
// built from Arbio's records with the same pure function the Brain view uses
// (src/domain/playbook), and from it the brief for the guest's unit. So the
// agent and a colleague looking at the Playbook decide from the same facts.
import { CLASSES, TOPICS, briefFor, buildBrain, topicsIn, type BrainSources } from '../../../domain/playbook/index.ts'
import type { AgentContext } from '../../agent/index.ts'
import type { Tx } from '../../postgres/index.ts'

type Knowledge = NonNullable<AgentContext['knowledge']>

const FACTS = 10
const TEXT = 420
const clip = (text: string) => (text.length > TEXT ? `${text.slice(0, TEXT - 1).trimEnd()}…` : text)

/** Arbio's records as the brain reads them. A handful of small tables: read whole, once per decision. */
async function sources(tx: Tx): Promise<BrainSources> {
  const [properties, units, people, knowledge, cleaningAndRepairs, emails, rules, workflows] = [
    await tx<BrainSources['properties']>`select resource_id, layer, pms_id, parent_pms_id, doc from properties`,
    await tx<BrainSources['units']>`select resource_id, pms_id, parent_pms_id, name, doc from units`,
    await tx<BrainSources['people']>`select id, type, name, parent_id, status, doc from people`,
    await tx<BrainSources['knowledge']>`select resource_id, status, ai_eligible, title, doc from knowledge`,
    await tx<BrainSources['cleaningAndRepairs']>`
      select job_id::text, unit_resource_id, department, status, scheduled_date::text, doc from cleaning_and_repairs
      where department = 'maintenance' or doc ->> 'notes' is not null`,
    await tx<BrainSources['emails']>`select id::text, to_char(received_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as received_at, subject, doc from emails`,
    await tx<BrainSources['rules']>`select id::text, category::text, title, applies_when, agent_does, status::text from rules`,
    await tx<NonNullable<BrainSources['workflows']>>`select id::text, name, rule_id::text, live_version_id::text from workflows`,
  ]
  return { properties: [...properties], units: [...units], people: [...people], knowledge: [...knowledge], cleaningAndRepairs: [...cleaningAndRepairs], emails: [...emails], rules: [...rules], workflows: [...workflows] }
}

/**
 * The brief for a unit, on the topic the given texts are about (the guest's
 * case's title, then the guest's message; the first one that names a topic wins, so a stray word in a follow-up ("the technician is at the door") does not change what an open case is about). Without
 * a topic: what is known about the unit. Null when the unit is not in the
 * brain. Never contains a door code, a key box code or a wifi password.
 */
export async function knowledgeFor(tx: Tx, unitId: string, texts: string[]): Promise<Knowledge | null> {
  const brain = buildBrain(await sources(tx))
  const topic = texts.map((text) => topicsIn('', text)[0]).find(Boolean) ?? null
  const brief = briefFor(brain, { placeId: unitId, topic, limit: FACTS, reader: 'agent' })
  if (!brief) return null
  const label = (id: string) => brief.layers.find((l) => l.id === id)?.label ?? ''
  return {
    about: brief.layers.map((l) => l.label).join(' · '),
    topic: topic ? TOPICS[topic].label : null,
    checkFirst: brief.watchOut.map((f) => ({ what: f.title, why: clip(f.why), nodeIds: f.nodeIds })),
    announcements: brief.notices.map((n) => ({
      id: n.id,
      title: n.label,
      text: clip(n.text),
      receivedAt: n.at,
      takesEffect: brain.nodes.find((node) => node.id === n.id)?.effectiveOn ?? null,
      about: label(n.from.id),
    })),
    facts: brief.facts.map((f) => ({
      id: f.id,
      kind: CLASSES[f.class].label,
      title: f.label,
      text: clip(f.text),
      date: f.at,
      from: label(f.from.id),
      status: f.status ?? null,
      needsChecking: f.needsChecking,
    })),
    whoActs: brief.who.map((w) => ({ name: w.label, role: w.role, about: clip(w.text) })),
  }
}
