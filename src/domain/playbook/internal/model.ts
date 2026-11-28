import type { ClassId, RelationId, TopicId } from './ontology.ts'

/**
 * What the brain is built from: rows as the tables hold them (a Supabase
 * select in the web app, SQL on the server). Only the columns the brain
 * reads; `doc` is the full record from the data pack.
 */
export type BrainSources = {
  properties: { resource_id: string; layer: string; pms_id: string; parent_pms_id: string | null; doc: unknown }[]
  units: { resource_id: string; pms_id: string; parent_pms_id: string; name: string; doc: unknown }[]
  people: { id: string; type: string; name: string; parent_id: string | null; status: string; doc: unknown }[]
  knowledge: { resource_id: string; status: string; ai_eligible: boolean; title: string; doc: unknown }[]
  cleaningAndRepairs: { job_id: number | string; unit_resource_id: string; department: string; status: string; scheduled_date: string | null; doc: unknown }[]
  emails: { id: string; received_at: string; subject: string; doc: unknown }[]
  rules: { id: string; category: string; title: string; applies_when: string; agent_does: string; status: string }[]
  workflows?: { id: string; name: string; rule_id: string | null; live_version_id: string | null }[]
  /** Current and upcoming reservations, to catch paid double bookings (HOW_WE_WORK §10 step 1). */
  reservations?: {
    resource_id: string
    unit_resource_id: string
    guest_full_name: string
    channel_name: string
    arrival_date: string
    departure_date: string
    lifecycle_state: string
    payment_state: string
    doc?: unknown
  }[]
  /** Berlin date (YYYY-MM-DD) for windowing upcoming double bookings; when omitted, checks all future/present paid clashes. */
  today?: string
}

/** The record a node was read from, so a colleague can check and fix it at the source. */
export type NodeSource = {
  table: 'properties' | 'units' | 'people' | 'knowledge' | 'cleaning_and_repairs' | 'emails' | 'rules' | 'workflows' | 'ontology'
  id: string
  /** The field of the record, for a place fact or a piece of equipment. */
  field?: string
}

export type BrainNode = {
  id: string
  class: ClassId
  label: string
  /** What it says. Door and key box codes are hidden, wifi passwords left out. */
  text: string
  /** When its source last said so (ISO date or time); null: the source carries no date. */
  at: string | null
  source: NodeSource
  /** Equipment: operational, out_of_order… Past job: finished, not_started. Rule: active, draft… */
  status?: string
  /** The topics it is about, the main one first. */
  topics: TopicId[]
  /** A knowledge entry that is not published or not marked AI eligible: colleagues see it, the agent is not given it. */
  staffOnly?: true
  /** A notice: the day it takes effect (YYYY-MM-DD), when the email names one. */
  effectiveOn?: string
}

export type BrainEdge = { from: string; rel: RelationId; to: string }

export type FindingKind = 'double_booking' | 'disagrees' | 'out_of_date' | 'not_working' | 'keeps_coming_back'

/** Something a colleague should check before the agent or a person relies on it. */
export type Finding = {
  id: string
  kind: FindingKind
  /** One line, e.g. "Two key box codes for Lindenhof Studio 11". */
  title: string
  /** What the sources say, so the reader can decide. Never contains a code. */
  why: string
  /** The place it matters for. */
  placeId: string
  topic: TopicId | null
  /** The entries involved, the one to check first. */
  nodeIds: string[]
  /** Staff-only finding (e.g. a double booking naming guests): colleagues see it, the agent never does. */
  staffOnly?: true
}

/**
 * Arbio's company knowledge as one graph: typed nodes, typed links between
 * them, and what needs checking. Every link satisfies the ontology.
 */
export type Brain = {
  nodes: BrainNode[]
  edges: BrainEdge[]
  findings: Finding[]
}
