// Turning a request body into an event: is it well formed, and may this sender raise it?
import type { z } from 'zod'
import { reservationOfPhoto } from '../photos/index.ts'
import { eventBodySchema, type actorSchema, type caseEventSchema } from './events.ts'

export type Actor = z.infer<typeof actorSchema>
export type CaseEvent = z.infer<typeof caseEventSchema>
export type EventType = CaseEvent['type']

export type ParsedEvent =
  | { ok: true; event: CaseEvent }
  /** invalid: the body is not a well-formed event. forbidden: this sender may not raise it. */
  | { ok: false; reason: 'invalid' | 'forbidden'; issues: string[] }

// Which sender may raise which event. Finer rules (only the holder reports on
// a job, a guest only during their stay) belong to casework.
const RAISED_BY: Record<EventType, readonly string[]> = {
  'guest.said': ['guest'],
  'guest.answered': ['guest'],
  'staff.said': ['admin'],
  'staff.tookOver': ['admin'],
  'staff.handedBack': ['admin'],
  'draft.sent': ['admin'],
  'draft.dismissed': ['admin'],
  'staff.resolved': ['admin'],
  'job.opened': ['admin', 'management'],
  'job.changed': ['admin', 'management', 'central_ops'], // Central Ops: its move jobs
  'move.held': ['central_ops'], // the calendar's Relocate
  'owner.answered': ['owner'],
  'money.requested': ['admin', 'management'],
  'money.done': ['finops'],
  'compensation.asked': ['admin'],
  'compensation.decided': ['admin'],
  'device.reported': ['system'],
  'partner.reported': ['partner', 'system'],
  'time.passed': ['system'],
  'help.requested': ['system'],
  'agent.paused': ['admin'],
  'agent.resumed': ['admin'],
  'agent.stoppedAll': ['admin'],
  'agent.told': ['admin'],
  'agent.levelSet': ['admin'],
  'agent.switched': ['admin'],
  'tool.set': ['admin'],
  'action.approved': ['admin'],
  'action.undone': ['admin'],
}

const senderOf = (actor: Actor) => (actor.kind === 'colleague' ? actor.role : actor.kind)

/**
 * Checks a POST /api/events body from `actor` and stamps it with `at`.
 * The sender comes from the session, never from the body; a guest can only
 * speak for their own reservation.
 */
export function parseEvent(body: unknown, actor: Actor, at: string): ParsedEvent {
  const parsed = eventBodySchema.safeParse(body)
  if (!parsed.success) {
    return {
      ok: false,
      reason: 'invalid',
      issues: parsed.error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`),
    }
  }
  const event = { ...parsed.data, at, actor } as CaseEvent
  if (event.type === 'guest.said' && !event.text && !event.photos?.length) {
    return { ok: false, reason: 'invalid', issues: ['text: write something or attach a photo'] }
  }
  if (!RAISED_BY[event.type].includes(senderOf(actor))) {
    return { ok: false, reason: 'forbidden', issues: [`${senderOf(actor)} may not send ${event.type}`] }
  }
  if (event.type === 'guest.said' && actor.kind === 'guest' && event.reservationId !== actor.reservationId) {
    return { ok: false, reason: 'forbidden', issues: ['a guest speaks only for their own reservation'] }
  }
  if (event.type === 'guest.said') {
    const photos = event.photos ?? []
    if (photos.some((p) => reservationOfPhoto(p) !== event.reservationId)) {
      return { ok: false, reason: 'forbidden', issues: ['photos: only photos of this reservation'] }
    }
  }
  return { ok: true, event }
}

/**
 * The sender as handled_events.actor stores it. Event ids are unique per sender,
 * so one sender reusing another's id neither blocks nor reads that event.
 */
export function actorKey(actor: Actor): string {
  switch (actor.kind) {
    case 'guest':
      return `guest:${actor.reservationId}`
    case 'colleague':
    case 'partner':
    case 'owner':
      return `${actor.kind}:${actor.personId}`
    case 'system':
      return `system:${actor.source}`
  }
}
