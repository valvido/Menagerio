// Playbook citations ("what the agent used", plan package 29): picks the
// highest-signal Playbook Brain entries from the brief handed to the agent so
// colleagues see clickable sources on the Case timeline and Agent live view.

export type PlaybookCitation = {
  /** Brain node id (e.g. `email:...`, `knowledge:...`, `repair:...`, `unit:...`). */
  id: string
  title: string
  /** Display class label (e.g. "Notice", "Knowledge entry", "Repair"). */
  kind: string
  /** True when the brain flagged this entry as stale, disagreeing, or recurring. */
  needsChecking?: boolean
}

export type KnowledgeBriefShape = {
  checkFirst: readonly { what: string; why: string; nodeIds?: readonly string[] }[]
  announcements: readonly { id: string; title: string }[]
  facts: readonly { id: string; kind: string; title: string; needsChecking: boolean }[]
}

/**
 * Selects up to `limit` Playbook Brain sources from the agent's knowledge
 * brief, highest-signal first: mailbox announcements, then facts flagged in
 * `checkFirst` or `needsChecking`, then remaining facts. Deduped by node id.
 */
export function citationsFromKnowledge(knowledge: KnowledgeBriefShape | null | undefined, limit = 6): PlaybookCitation[] {
  if (!knowledge || limit <= 0) return []
  const flaggedIds = new Set(knowledge.checkFirst.flatMap((c) => c.nodeIds ?? []))
  const seen = new Set<string>()
  const out: PlaybookCitation[] = []

  const add = (item: PlaybookCitation) => {
    if (!item.id || !item.title || seen.has(item.id) || out.length >= limit) return
    seen.add(item.id)
    out.push(item)
  }

  for (const a of knowledge.announcements) {
    add({ id: a.id, title: a.title, kind: 'Notice' })
  }
  for (const f of knowledge.facts) {
    if (f.needsChecking || flaggedIds.has(f.id)) {
      add({ id: f.id, title: f.title, kind: f.kind, needsChecking: true })
    }
  }
  for (const f of knowledge.facts) {
    add({ id: f.id, title: f.title, kind: f.kind })
  }
  return out
}

/** Reads validated citations from an internal `knowledge_used` event's JSONB `data`. */
export function citationsFromEventData(data: unknown): PlaybookCitation[] {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return []
  const sources = (data as { sources?: unknown }).sources
  if (!Array.isArray(sources)) return []
  const out: PlaybookCitation[] = []
  for (const raw of sources) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const r = raw as Record<string, unknown>
    if (typeof r.id !== 'string' || !r.id || typeof r.title !== 'string' || !r.title) continue
    out.push({
      id: r.id,
      title: r.title,
      kind: typeof r.kind === 'string' && r.kind ? r.kind : 'Fact',
      ...(r.needsChecking === true ? { needsChecking: true } : {}),
    })
  }
  return out
}

/** Deep-link into the Playbook Brain focused on a single node. */
export const brainNodeUrl = (nodeId: string): string => `/admin/playbook?view=brain&node=${encodeURIComponent(nodeId)}`
