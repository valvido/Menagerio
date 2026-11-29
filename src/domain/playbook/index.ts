// The Playbook's brain: Arbio's company knowledge as one graph, so a colleague
// and the agent decide from the same facts. Pure, shared by the web (the Brain
// view of the Playbook) and the server (the agent's context).
//
//   buildBrain(sources)            records → typed nodes, typed links, what needs checking
//   briefFor(brain, { placeId })   what matters for a decision at one place, on one topic
//
// The ontology (CLASSES, RELATIONS, TOPICS) says which kinds of things exist
// and how they may be linked; buildBrain leaves out a link it does not allow.
// Nothing here shows a door or key box code. See "24 · Playbook: company
// knowledge"; described in jury-technical-documentation/ai-agent.md, "The Playbook brain".

export { CLASSES, RELATIONS, TOPICS, TOPIC_IDS, isA, isInferred, relationAllows, rootOf, topicsIn, type ClassId, type RelationId, type TeamKind, type TopicId } from './internal/ontology.ts'
export type { Brain, BrainEdge, BrainNode, BrainSources, Finding, FindingKind, NodeSource } from './internal/model.ts'
export { buildBrain } from './internal/build.ts'
export { briefFor, type Brief, type BriefActor, type BriefFact } from './internal/brief.ts'
export { brainNodeUrl, citationsFromEventData, citationsFromKnowledge, type KnowledgeBriefShape, type PlaybookCitation } from './internal/citations.ts'
