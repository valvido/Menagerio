// Values and ids the events share with the database. Each list must hold
// exactly the values of its Postgres enum: the compiler checks it against the
// generated types, so a migration that changes an enum breaks the build here.
import { z } from 'zod'
import type { Database } from '../db.types.ts'

type DbEnum<N extends keyof Database['public']['Enums']> = Database['public']['Enums'][N]

/** The same values as the Postgres enum E, no more and no fewer. */
const sameAs =
  <E extends string>() =>
  <const T extends readonly [E, ...E[]]>(values: T & ([E] extends [T[number]] ? unknown : 'misses a value')) =>
    z.enum(values)

export const jobKind = sameAs<DbEnum<'job_kind'>>()(['repair', 'check', 'cleaning', 'bring_item', 'move'])
export const urgency = sameAs<DbEnum<'urgency'>>()(['urgent', 'high', 'medium', 'low'])
export const jobStage = sameAs<DbEnum<'job_stage'>>()(['accepted', 'en_route', 'on_site', 'in_progress', 'done'])
export const jobWaitingFor = sameAs<DbEnum<'job_waiting_for'>>()(['decision', 'owner_consent', 'parts', 'building_management', 'guest'])
export const ownerConsent = sameAs<DbEnum<'owner_consent'>>()(['asked', 'given', 'refused'])
export const jobOutcome = sameAs<DbEnum<'job_outcome'>>()(['fixed_on_site', 'needs_technician', 'needs_owner_ok', 'needs_move'])
export const needsYouReason = sameAs<DbEnum<'needs_you_reason'>>()(['guest_asked', 'agent_unsure', 'rule', 'unverified_contact', 'agent_off'])
export const agentLevel = sameAs<DbEnum<'agent_level'>>()(['fast', 'balanced', 'careful'])
export const toolMode = sameAs<DbEnum<'agent_tool_mode'>>()(['on', 'ask', 'off'])
export const compensationReason = sameAs<DbEnum<'compensation_reason'>>()(['promise_not_kept', 'left_flat', 'asks_back', 'after_fix'])
export const agentSwitch = z.enum(['all', 'guest_chat', 'voice', 'tickets', 'workflows'])

// Ids, in the formats the database uses.
export const caseId = z.string().regex(/^C-[0-9]+$/, 'a case id, like C-2040')
export const jobId = z.string().regex(/^J-[0-9]+$/, 'a job id, like J-5120')
export const reservationId = z.string().regex(/^rsv-[0-9a-f]+$/, 'a reservation id, like rsv-3eeb36b503f1')
export const unitId = z.string().regex(/^unt-[0-9a-f]+$/, 'a unit id, like unt-a80ad179fd0b')
export const buildingOrPropertyId = z.string().regex(/^(bld|prp)-[0-9a-f]+$/, 'a building or property id')
export const personId = z.string().regex(/^[0-9a-f]{24}$/, 'a person id from people')
export const messageId = z.uuid()
export const heldActionId = z.uuid()
export const moneyItemId = z.string().regex(/^M-[0-9]+$/, 'a money item id, like M-1001')
export const lockId = z.string().min(1).max(100)
/** The same format as handled_events.id in the database. */
export const eventId = z.string().regex(/^[A-Za-z0-9._:-]{1,200}$/, 'an event id: letters, digits and . _ : -')

export const time = z.iso.datetime({ offset: true })
export const date = z.iso.date()
export const text = z.string().trim().min(1).max(4000)
export const shortText = z.string().trim().min(1).max(200)

/**
 * What our server found when it checked a sign-in that did not work:
 *   matches           booking code and last name match a current reservation
 *   no_booking_code   the guest gave no booking code
 *   code_not_found    no reservation has this booking code
 *   name_differs      the code exists, but the last name on it is different
 *   stay_not_current  the booking is cancelled, expired, a no-show, or the stay is over
 */
export const signInCheck = z.enum(['matches', 'no_booking_code', 'code_not_found', 'name_differs', 'stay_not_current'])
