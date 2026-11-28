// "Can't get in?": someone who could not sign in asked for help in the chat on
// the sign-in page. A verified guest's problem joins their conversation and the
// agent works it as usual; an unverified contact goes straight to a person
// (GLOSSARY: unverified contact), with no door codes before they are verified.
// Either way Guest Communication sees that sign-in failed, and why.
import type { SignInCheck } from '../../../domain/events/index.ts'
import { actorRow, type Ctx, type EventOf } from './context.ts'
import { guestMessage } from './conversation.ts'
import { insertEvent } from './store.ts'
import { shorten } from './tools.ts'

type HelpEvent = EventOf<'help.requested'>

/** Why sign-in did not work, as Guest Communication reads it. */
export const SIGN_IN_CHECK: Record<SignInCheck, string> = {
  matches: 'Booking code and last name match this booking: the sign-in form itself may have failed them.',
  no_booking_code: 'They gave no booking code.',
  code_not_found: 'No booking has this booking code.',
  name_differs: 'The booking code exists, but the last name on that booking is different.',
  stay_not_current: 'The booking is cancelled, expired or a no-show, or the stay is over.',
}

/** The handover note for an unverified contact: everything a colleague needs to call them back and check who they are. */
export function unverifiedNote(event: Pick<HelpEvent, 'problem' | 'given' | 'signIn' | 'nearReservationId'>): string {
  const { given } = event
  const parts = [
    `Couldn't sign in and asked for help: "${shorten(event.problem, 300)}".`,
    `Gave last name ${given.lastName ? `"${given.lastName}"` : 'none'}, booking code ${given.bookingCode ? `"${given.bookingCode}"` : 'none'}.`,
    given.contact ? `Reach them at ${given.contact}.` : 'Left no phone or email.',
    `Sign-in check: ${SIGN_IN_CHECK[event.signIn]}`,
    event.nearReservationId ? `Booking code belongs to ${event.nearReservationId}.` : null,
    'Not verified: verify them before sharing door codes or details of the stay.',
  ]
  return parts.filter(Boolean).join(' ')
}

export async function helpRequested(ctx: Ctx<HelpEvent>) {
  if (ctx.event.reservationId) return verifiedGuest(ctx, ctx.event.reservationId)
  return unverifiedContact(ctx)
}

/** The server checked booking code and last name: the guest is signed in now, and their problem is a message like any other. */
async function verifiedGuest(ctx: Ctx<HelpEvent>, reservationId: string) {
  const { event } = ctx
  await guestMessage(ctx, {
    reservationId,
    text: event.problem,
    channel: 'chat',
    signInTrouble: {
      summary: 'Couldn’t sign in with the form, then verified in the “Can’t get in?” chat',
      why: SIGN_IN_CHECK[event.signIn],
      data: flagData(event),
    },
  })
}

/** Nobody could check who this is: a case for a person, in Needs you. */
async function unverifiedContact(ctx: Ctx<HelpEvent>) {
  const { tx, event, out, stamp } = ctx
  const at = stamp()
  const note = unverifiedNote(event)
  const [row] = await tx<{ id: string }[]>`
    insert into cases (reservation_resource_id, title, guest_title, status, urgency, needs_you_reason, handover_note, created_at, updated_at)
    values (null, ${`Can't sign in: ${shorten(event.problem, 60)}`}, 'Your request', 'needs_you', 'high', 'unverified_contact', ${note}, ${at}, ${at})
    returning id`
  const caseId = row.id
  await insertEvent(tx, { caseId, kind: 'case_opened', actor: actorRow(event.actor), visibility: 'internal', summary: 'Opened from the “Can’t get in?” chat' }, stamp())
  await signInTrouble(ctx, caseId, 'Couldn’t sign in and could not be verified')
  await insertEvent(
    tx,
    { caseId, kind: 'needs_you', actor: actorRow(event.actor), visibility: 'internal', summary: 'Handed to a person', why: note, data: { reason: 'unverified_contact' } },
    stamp(),
  )
  out.changedCase(caseId)
  out.handedToPerson.push({ caseId, reason: 'unverified_contact' })
}

/** What the "Couldn't sign in" flag records: the server's check, what they gave, and the booking the code belongs to. */
const flagData = (event: HelpEvent): Record<string, unknown> => ({
  signIn: event.signIn,
  given: event.given,
  ...(event.nearReservationId ? { nearReservationId: event.nearReservationId } : {}),
})

/** The flag Guest Communication sees on the case: sign-in failed, what they gave, and why it did not match. */
async function signInTrouble(ctx: Ctx<HelpEvent>, caseId: string, summary: string) {
  const { event } = ctx
  await insertEvent(
    ctx.tx,
    { caseId, kind: 'sign_in_trouble', actor: actorRow(event.actor), visibility: 'internal', summary, why: SIGN_IN_CHECK[event.signIn], data: flagData(event) },
    ctx.stamp(),
  )
}
