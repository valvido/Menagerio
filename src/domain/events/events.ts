// Every change to a case is one of these events, sent to casework.handle.
// Words follow GLOSSARY.md.
import { z } from 'zod'
import {
  agentLevel,
  agentSwitch,
  buildingOrPropertyId,
  caseId,
  compensationReason,
  date,
  eventId,
  heldActionId,
  jobId,
  jobKind,
  jobOutcome,
  jobStage,
  jobWaitingFor,
  lockId,
  messageId,
  moneyItemId,
  ownerConsent,
  personId,
  reservationId,
  shortText,
  signInCheck,
  text,
  time,
  toolMode,
  unitId,
  urgency,
} from './values.ts'
import { MAX_PHOTOS_PER_MESSAGE, photoPath } from '../photos/index.ts'

// Who sent an event. Our server sets it from the session or from its own
// sources; it is never read from a request body. The agent sends no events:
// it acts inside casework, and what it does is part of the outcome.
export const actorSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('guest'), reservationId }),
  z.strictObject({ kind: z.literal('colleague'), personId, teamId: personId, role: z.enum(['admin', 'management', 'central_ops', 'finops']) }),
  z.strictObject({ kind: z.literal('partner'), personId }), // an outside company: technician, cleaning partner
  z.strictObject({ kind: z.literal('owner'), personId }), // a flat's owner (people.type 'Owner'), in the owner app
  // building: the building management's reply form (package 22)
  z.strictObject({ kind: z.literal('system'), source: z.enum(['timer', 'lock', 'world', 'helpdesk', 'building']) }),
])

/**
 * What the guest is offered when a move job's option is chosen: written for
 * the guest, prepared by casework in code (src/domain/moves), never by the model.
 */
export const preparedOfferSchema = z.strictObject({
  kind: z.enum(['move', 'hotel', 'refund']),
  unitId: unitId.optional(), // move: the flat
  from: date, // the first night
  to: date, // the morning after the last night
  amountEur: z.number().nonnegative().optional(), // refund: what the guest gets back
  title: text.max(200),
  details: text.max(1000),
  downgrade: text.max(300).optional(),
})

/** One option the team a job is handed to can choose on a decision job. Stored as is in jobs.decision_options. */
export const decisionOptionSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9_-]{1,40}$/),
  label: text,
  costEur: z.number().nonnegative().optional(),
  when: time.optional(),
  needsOwnerConsent: z.boolean().default(false),
  /** Move jobs only: the offer the guest gets when this option is chosen. */
  offer: preparedOfferSchema.optional(),
})

/** The options on a decision job: at least one, each id once. Also parses jobs.decision_options. */
export const decisionOptionsSchema = z
  .array(decisionOptionSchema)
  .min(1)
  .refine((options) => new Set(options.map((o) => o.id)).size === options.length, 'each option id once')

// What a job covers: one reservation, one unit, or a building or property (multi-unit).
const jobTarget = z.discriminatedUnion('scope', [
  z.strictObject({ scope: z.literal('reservation'), reservationId }),
  z.strictObject({ scope: z.literal('unit'), unitId }),
  z.strictObject({ scope: z.literal('multi_unit'), propertyId: buildingOrPropertyId }),
])

/** A new job. Casework sets the due time from the urgency, and the status from the options. */
export const jobDraftSchema = z.strictObject({
  kind: jobKind,
  title: text,
  details: text.optional(),
  target: jobTarget,
  handedToId: personId, // a team
  urgency,
  dispatchedToId: personId.optional(), // an outside company
  followsJobId: jobId.optional(), // the job whose report led to this one
  decisionOptions: decisionOptionsSchema.optional(), // the job waits for Property Management to choose
})

/** One change to a job, made by the colleague who holds it, their team, or Guest Communication. */
export const jobChangeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('take') }), // the sender holds the job from now on
  z.strictObject({ kind: z.literal('handOver'), toPersonId: personId }), // to a colleague
  z.strictObject({ kind: z.literal('handTo'), teamId: personId }), // to another team; nobody holds it then
  z.strictObject({ kind: z.literal('askToJoin'), personId }),
  z.strictObject({ kind: z.literal('choose'), optionId: decisionOptionSchema.shape.id }), // decide
  z.strictObject({ kind: z.literal('ownerConsent'), consent: ownerConsent }), // recorded by Property Management, e.g. after a call
  z.strictObject({ kind: z.literal('askOwner') }), // ask the flat's owner to choose among the options, in writing
  z.strictObject({ kind: z.literal('dispatch'), toId: personId, bookedFor: time.optional() }),
  z.strictObject({ kind: z.literal('plan'), plannedFor: time }), // when the holder plans to go
  z.strictObject({ kind: z.literal('stage'), stage: jobStage }), // accepted, en route, on site…
  z.strictObject({ kind: z.literal('wait'), for: jobWaitingFor }),
  z.strictObject({ kind: z.literal('report'), outcome: jobOutcome, report: text.optional() }),
  z.strictObject({ kind: z.literal('check') }), // Property Management checked the finished work
])

/**
 * One update the agent makes to a job (its updateJob tool, or a workflow's
 * "update a ticket" step). Not an event: the agent acts inside casework.
 */
export const jobUpdateSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('handTo'), teamId: personId, reason: text.optional() }), // to another team
  z.strictObject({ kind: z.literal('urgency'), urgency, reason: text.optional() }), // raise or lower; the due time follows
  z.strictObject({ kind: z.literal('due'), dueAt: time, reason: text.optional() }), // move the due time
  z.strictObject({ kind: z.literal('cancel'), reason: text }), // no longer needed
  z.strictObject({ kind: z.literal('close'), report: text }), // the agent finished it itself
  z.strictObject({ kind: z.literal('link'), caseId }), // serves one more case
])

/** What a flat's owner answers to a consent request: one of the job's options, agreed in writing, or "call me first". */
export const ownerAnswerSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('choose'), optionId: decisionOptionSchema.shape.id, inWriting: z.literal(true) }),
  z.strictObject({ kind: z.literal('call') }),
])

/**
 * Money FinOps pays out or claims, handed over by another desk: a refund
 * Guest Experience approved, or a deposit claim for damage after a stay (the
 * cleaning report: what broke, the photos, the quote). Becomes one row in
 * money_items, open on the FinOps desk until FinOps marks it done.
 * Payments and company invoices are not requested: they follow the bookings.
 */
export const moneyRequestSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('refund'),
    reservationId, // the guest who gets the money back
    amountEur: z.number().positive().max(100_000),
    reason: text.max(500), // "2 nights, heating off"
    caseId: caseId.optional(), // the case it settles
    jobId: jobId.optional(), // the job it came from: one refund per job
  }),
  z.strictObject({
    kind: z.literal('deposit_claim'),
    reservationId, // the guest who stayed
    amountEur: z.number().positive().max(100_000), // the quote
    reason: text.max(500), // "2 broken glasses, wine stain on the sofa"
    details: text.optional(),
    photoPaths: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
    caseId: caseId.optional(),
    jobId: jobId.optional(), // the cleaning job whose report found it
  }),
])

/**
 * A guest asks for compensation above what the agent may offer: the case goes
 * to the Guest Experience desk with what the decision rests on (GX-Desk).
 */
export const compensationAskSchema = z.strictObject({
  reason: compensationReason, // promise not kept, left the flat, asks something back, decide after the fix
  asks: text.max(300), // what they ask, in a few words: "40% back"
  askedPercent: z.number().positive().max(100).optional(),
  askedEur: z.number().positive().max(100_000).optional(),
  problem: text.max(200), // "No heat"
  coreFunction: z.boolean(), // heating, hot water, a bed, a way in
  nightsAffected: z.number().int().min(0).max(365),
  fixedAt: time.optional(), // when it was fixed; none: not yet
  ourMiss: text.max(300).optional(), // "No follow-up"
})

const atLeastOne = (keys: string[]) => (value: Record<string, unknown>) => keys.some((key) => value[key] !== undefined)

/**
 * All event types with their fields. `meta` is what every event carries besides
 * its type: just the id in a request body, plus time and sender once the server
 * has them.
 */
const eventSchema = <M extends z.core.$ZodLooseShape>(meta: M) =>
  z.discriminatedUnion('type', [
    /**
     * A guest wrote or spoke to us, in the guest app. `photos`: what they
     * attached, uploaded first (POST /api/photos). With photos the text may be empty.
     */
    z.strictObject({
      ...meta,
      type: z.literal('guest.said'),
      reservationId,
      text: z.string().trim().max(4000),
      channel: z.enum(['chat', 'voice']),
      photos: z.array(photoPath).max(MAX_PHOTOS_PER_MESSAGE).optional(),
    }),
    /** The guest says yes or no to the one offer on their request (a move, a hotel, a refund). */
    z.strictObject({ ...meta, type: z.literal('guest.answered'), caseId, offerId: z.uuid(), answer: z.enum(['yes', 'no']) }),
    /** A colleague wrote to the guest directly. */
    z.strictObject({ ...meta, type: z.literal('staff.said'), caseId, text }),
    /** A colleague takes the conversation from the agent. */
    z.strictObject({ ...meta, type: z.literal('staff.tookOver'), caseId }),
    /** A colleague gives the conversation back to the agent. */
    z.strictObject({ ...meta, type: z.literal('staff.handedBack'), caseId }),
    /** A colleague sends an agent draft to the guest, maybe edited. */
    z.strictObject({ ...meta, type: z.literal('draft.sent'), caseId, draftId: messageId, edited: text.optional() }),
    /** A colleague throws an agent draft away. */
    z.strictObject({ ...meta, type: z.literal('draft.dismissed'), caseId, draftId: messageId }),
    /** A colleague closes a case without the guest's confirmation, with the reason (guest left, no answer). */
    z.strictObject({ ...meta, type: z.literal('staff.resolved'), caseId, reason: text }),
    /** A colleague opens a job, for the cases it serves (none, one, or several for a building). */
    z.strictObject({ ...meta, type: z.literal('job.opened'), caseIds: z.array(caseId).max(50).default([]), job: jobDraftSchema }),
    /** A job moves on: taken, decided, dispatched, a stage, reported, checked, handed over. */
    z.strictObject({ ...meta, type: z.literal('job.changed'), jobId, change: jobChangeSchema }),
    /**
     * Central Ops holds a free flat for a guest who has to move (the calendar's
     * Relocate, e.g. a double booking) and offers it to them: a move job with
     * that flat chosen, and the message to the guest (the agent's draft, maybe edited) first.
     */
    z.strictObject({ ...meta, type: z.literal('move.held'), reservationId, unitId, reason: z.enum(['double_booking', 'flat_unusable']), message: text.max(1000) }),
    /** A flat's owner answers a consent request on a job, signed with their name. */
    z.strictObject({ ...meta, type: z.literal('owner.answered'), jobId, answer: ownerAnswerSchema, signedAs: text.max(200) }),
    /** Guest Experience hands FinOps a refund, or Property Management a deposit claim. */
    z.strictObject({ ...meta, type: z.literal('money.requested'), item: moneyRequestSchema }),
    /** Guest Communication hands a guest's compensation request to Guest Experience (the agent does it with a tool). */
    z.strictObject({ ...meta, type: z.literal('compensation.asked'), caseId, ask: compensationAskSchema }),
    /** Guest Experience (at weekends Guest Communication, within its limits) decides: one option, and the message the guest gets. */
    z.strictObject({ ...meta, type: z.literal('compensation.decided'), requestId: z.uuid(), optionId: z.enum(['nights', 'asked', 'voucher']), message: text.max(2000) }),
    /** FinOps closes a money thing: paid, charged, claimed or invoiced. */
    z.strictObject({ ...meta, type: z.literal('money.done'), itemId: moneyItemId, note: text.max(500).optional() }),
    /** A smart lock reports a problem or a code being used. */
    z.strictObject({
      ...meta,
      type: z.literal('device.reported'),
      lockId,
      report: z.enum(['battery_critical', 'code_used', 'unreachable']),
      /** code_used: whose code it was, when the lock knows (a guest's personal code). */
      codeOf: reservationId.optional(),
    }),
    /** An outside company or building management called, texted or emailed about a job or case. */
    z
      .strictObject({
        ...meta,
        type: z.literal('partner.reported'),
        jobId: jobId.optional(),
        caseId: caseId.optional(),
        from: text, // e.g. "Haustechnik Kowalczyk", "Hausverwaltung Lindenhof"
        channel: z.enum(['phone', 'sms', 'email']),
        text,
      })
      .refine(atLeastOne(['jobId', 'caseId']), 'a partner report is about a job or a case'),
    /**
     * Someone who could not sign in asked for help in the "Can't get in?" chat
     * on the sign-in page. Raised by our server only: with `reservationId` once
     * it checked booking code and last name (the agent then works the case as
     * usual), without it for an unverified contact, who goes to a person.
     */
    z.strictObject({
      ...meta,
      type: z.literal('help.requested'),
      problem: text,
      reservationId: reservationId.optional(),
      given: z.strictObject({ lastName: shortText.optional(), bookingCode: shortText.optional(), contact: shortText.optional() }),
      signIn: signInCheck,
      /** The reservation the booking code belongs to, when the last name did not match or the stay is not current. */
      nearReservationId: reservationId.optional(),
    }),
    // Agent control (admin, Guest Communication): supervising the agent live.
    /** A colleague pauses the agent on a case: it does not decide there until resumed. */
    z.strictObject({ ...meta, type: z.literal('agent.paused'), caseId }),
    /** A colleague lets the agent work on a paused case again. */
    z.strictObject({ ...meta, type: z.literal('agent.resumed'), caseId }),
    /** Stop all: every agent off, every case the agent holds handed to people. */
    z.strictObject({ ...meta, type: z.literal('agent.stoppedAll') }),
    /** A colleague tells the agent what to do on a case, maybe instead of an action it holds. */
    z.strictObject({ ...meta, type: z.literal('agent.told'), caseId, text: text.max(1000), insteadOf: heldActionId.optional() }),
    /** A colleague sets the agent level for a case. */
    z.strictObject({ ...meta, type: z.literal('agent.levelSet'), caseId, level: agentLevel }),
    /** A colleague switches an agent (or all of them) on or off. */
    z.strictObject({ ...meta, type: z.literal('agent.switched'), agent: agentSwitch, on: z.boolean() }),
    /** A colleague sets what a tool may do: on, ask first, off, and how often per stay. */
    z.strictObject({
      ...meta,
      type: z.literal('tool.set'),
      tool: z.string().regex(/^[A-Za-z]{1,60}$/),
      mode: toolMode,
      maxPerStay: z.number().int().min(0).max(100).nullable(),
    }),
    /** A colleague approves an action the agent held for them, maybe with changed arguments. */
    z.strictObject({ ...meta, type: z.literal('action.approved'), actionId: heldActionId, args: z.record(z.string(), z.unknown()).optional() }),
    /** A colleague undoes the agent's last action that can be undone on a case (a job it opened is cancelled). */
    z.strictObject({ ...meta, type: z.literal('action.undone'), caseId }),
    /** A due time or a wait ran out. */
    z
      .strictObject({
        ...meta,
        type: z.literal('time.passed'),
        caseId: caseId.optional(),
        jobId: jobId.optional(),
        reason: z.enum(['due', 'wait_over']),
      })
      .refine(atLeastOne(['caseId', 'jobId']), 'a timer is about a case or a job'),
  ])

/** A request body for POST /api/events: the event without time and sender. */
export const eventBodySchema = eventSchema({ id: eventId })

/** A whole event, as casework.handle receives it. */
export const caseEventSchema = eventSchema({ id: eventId, at: time, actor: actorSchema })
