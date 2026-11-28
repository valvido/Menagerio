// What a colleague may do on a case, by who holds the conversation and the
// case status. Pure, no React. Casework enforces the same on the server; the
// screen only shows the buttons that will work.
import { mayTalkToGuests, type AdminDesk } from '../../../../domain/teams'
import type { CaseRow } from './cases'

/** Who talks to the guest right now. */
export type HeldBy = 'agent' | 'me' | 'colleague'

export type CaseActions = {
  heldBy: HeldBy
  takeOver: boolean
  handBack: boolean
  /** Write to the guest as a colleague. */
  reply: boolean
  /** Send (maybe edited) or dismiss the agent's open draft. */
  answerDraft: boolean
  /** Hand work to a team: open a job for this case. */
  openJob: boolean
  /** Call the guest in Live assist: the call is yours and you hold the conversation. */
  callGuest: boolean
  /** Close the case manually with a recorded reason (decision D3), including unverified contacts. */
  resolve: boolean
}

const NOTHING = { takeOver: false, handBack: false, reply: false, answerDraft: false, openJob: false, callGuest: false, resolve: false }

export function heldBy(c: Pick<CaseRow, 'taken_over_by_id'>, me: string): HeldBy {
  if (c.taken_over_by_id === null) return 'agent'
  return c.taken_over_by_id === me ? 'me' : 'colleague'
}

/**
 * - A resolved case is read only.
 * - Only Guest Communication talks to the guest; Guest Experience reads the
 *   conversation and hands work to teams.
 * - While the agent holds the conversation: take over (a Needs you case is
 *   waiting for exactly that).
 * - Once you took over: reply, send or dismiss the agent's drafts, hand back
 *   to the agent.
 * - While another colleague holds it: no answering, so two people never
 *   answer the same guest at once; take it over from them first (a shift
 *   ends, someone is away). Opening jobs stays possible.
 * - An unverified contact (no reservation, from "Can't get in?") has no chat:
 *   take it over and reach them by phone or email; no replies, drafts or
 *   handing back to the agent.
 * - Call guest: whoever may answer the guest now or take over from the agent
 *   (calling takes the conversation over); not while a colleague holds it, and
 *   not an unverified contact, who has no stay to call.
 */
export function caseActions(
  c: Pick<CaseRow, 'status' | 'taken_over_by_id'> & { reservation_resource_id?: string | null },
  me: { personId: string; desk: AdminDesk | null },
): CaseActions {
  const held = heldBy(c, me.personId)
  if (c.status === 'resolved') return { heldBy: held, ...NOTHING }
  if (!mayTalkToGuests(me.desk)) return { heldBy: held, ...NOTHING, openJob: me.desk !== null }
  if (c.reservation_resource_id === null) return { heldBy: held, ...NOTHING, takeOver: held !== 'me', openJob: true, resolve: true }
  switch (held) {
    case 'agent':
      return { heldBy: held, ...NOTHING, takeOver: true, openJob: true, callGuest: true, resolve: true }
    case 'me':
      return { heldBy: held, takeOver: false, handBack: true, reply: true, answerDraft: true, openJob: true, callGuest: true, resolve: true }
    case 'colleague':
      return { heldBy: held, ...NOTHING, takeOver: true, openJob: true, resolve: true }
  }
}
