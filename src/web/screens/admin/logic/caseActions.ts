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

/** An action the agent held for a person to approve (agent_held_actions). */
export type HeldStep = { id: string; case_id: string; tool: string; args: unknown; status: string; created_at: string }

const DOOR_WORDS: Record<string, string> = { gate: 'courtyard gate', house_door: 'house door', apartment_door: 'apartment door' }
/** Tools that mean a guest is standing at a door. */
const DOOR_TOOLS = new Set(['unlockDoor', 'giveBackupKey', 'checkLock'])

/** The button text for approving what the agent wants to do next. */
export function stepLabel(tool: string, args: unknown): string {
  const a = args && typeof args === 'object' ? (args as Record<string, unknown>) : {}
  switch (tool) {
    case 'unlockDoor':
      return `Unlock ${DOOR_WORDS[String(a.door)] ?? 'the door'} now`
    case 'giveBackupKey':
      return 'Send key box code'
    case 'reply':
      return 'Send the agent’s reply'
    case 'openJob':
      return 'Open the job'
    default:
      return 'Do the agent’s next step'
  }
}

export type UrgentCardActions = {
  /** The lime button: approve the agent's held step, or take over when there is none. */
  primary: { kind: 'approve'; actionId: string; label: string } | { kind: 'takeOver'; label: string } | null
  /** "Take over" as a second button, when the agent's step is the first and there is no key box button (at most two others). */
  takeOver: boolean
  /** "Send key box code": a guest at a door, and the key box is not already the agent's step. */
  keyBox: boolean
  callGuest: boolean
  /** The reply field: send the agent's draft or write to the guest. Writing takes the conversation over. */
  write: boolean
  /** The guest is at a door, so the wait reads "waiting outside". */
  atDoor: boolean
}

/**
 * What an Urgent now card offers, from caseActions and the agent's held step
 * for this case (its newest one still held). Approving, the key box and
 * writing are only for whoever may talk to the guest; while a colleague holds
 * the conversation only "Take over" is offered, so two people never answer
 * the same guest.
 */
export function urgentCardActions(
  c: Pick<CaseRow, 'id' | 'status' | 'taken_over_by_id'> & { reservation_resource_id: string | null },
  me: { personId: string; desk: AdminDesk | null },
  held: readonly HeldStep[],
): UrgentCardActions {
  const actions = caseActions(c, me)
  const step = held
    .filter((h) => h.case_id === c.id && h.status === 'held')
    .reduce<HeldStep | null>((latest, h) => (!latest || h.created_at > latest.created_at ? h : latest), null)
  const atDoor = step !== null && DOOR_TOOLS.has(step.tool)
  const mayAct = actions.callGuest // the agent or I hold a guest's conversation, and I may talk to guests
  const primary: UrgentCardActions['primary'] =
    mayAct && step
      ? { kind: 'approve', actionId: step.id, label: stepLabel(step.tool, step.args) }
      : actions.takeOver
        ? { kind: 'takeOver', label: actions.heldBy === 'colleague' ? 'Take over from colleague' : 'Take over' }
        : null
  const keyBox = mayAct && atDoor && step?.tool !== 'giveBackupKey'
  return {
    primary,
    takeOver: primary?.kind === 'approve' && actions.takeOver && !keyBox,
    keyBox,
    callGuest: actions.callGuest,
    write: actions.answerDraft || (actions.heldBy === 'agent' && actions.callGuest),
    atDoor,
  }
}
