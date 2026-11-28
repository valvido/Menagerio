// The Moves desk: Central Ops' move jobs and Guest Experience's refunds, with
// each option and where it stands with the guest. Pure: no React, no I/O.
import type { Tables } from '../../../domain/db.types'
import { decisionOptionsSchema, type Actor, type DecisionOption } from '../../../domain/events'
import { allowedChanges, type JobState } from '../../../domain/jobs'

export type JobRow = Tables<'jobs'>

export type OfferRow = Tables<'offers'>

/** Where an option stands with the guest. */
export type OptionState = 'available' | 'offered' | 'accepted' | 'declined' | 'expired' | 'withdrawn'

/** The move jobs handed to my team that are not done, the ones needing a choice first, then by due time. */
export function movesFor(jobs: readonly JobRow[], teamId: string): JobRow[] {
  const rank = (j: JobRow) => (j.waiting_for === 'decision' ? 0 : j.waiting_for === 'guest' ? 1 : 2)
  return jobs
    .filter((j) => j.kind === 'move' && j.handed_to_id === teamId && j.status !== 'done' && j.status !== 'cancelled')
    .sort((a, b) => rank(a) - rank(b) || Date.parse(a.due_at) - Date.parse(b.due_at))
}

/** The job's options, or none when they do not parse. */
export function optionsOf(job: Pick<JobRow, 'decision_options'>): DecisionOption[] {
  const parsed = decisionOptionsSchema.safeParse(job.decision_options)
  return parsed.success ? parsed.data : []
}

/** Each option with where it stands: the latest offer made from it on this job decides. */
export function optionStates(job: JobRow, offers: readonly OfferRow[]): { option: DecisionOption; state: OptionState; offer: OfferRow | null }[] {
  const mine = offers.filter((o) => o.job_id === job.id).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
  return optionsOf(job).map((option) => {
    const offer = mine.find((o) => o.option_id === option.id) ?? null
    const state: OptionState = !offer ? 'available' : offer.status === 'open' ? 'offered' : offer.status
    return { option, state, offer }
  })
}

/** The offer the guest has to answer on this job, if any. */
export const openOfferOf = (job: JobRow, offers: readonly OfferRow[]) => offers.find((o) => o.job_id === job.id && o.status === 'open') ?? null

/** Where a move job stands, in a few words for the list. */
export function moveStage(job: JobRow): string {
  if (job.waiting_for === 'decision') return 'choose what to offer'
  if (job.waiting_for === 'guest') return 'waiting for the guest'
  return job.decision === 'refund' ? 'send the refund' : 'book it'
}

const asState = (job: JobRow): JobState => ({
  id: job.id,
  kind: job.kind,
  status: job.status,
  waitingFor: job.waiting_for,
  stage: job.stage,
  handedToId: job.handed_to_id,
  heldById: job.held_by_id,
  dispatchedToId: job.dispatched_to_id,
  bookedFor: job.booked_for,
  decisionOptions: optionsOf(job),
  decision: job.decision,
  ownerConsent: job.owner_consent,
  ownerChoice: job.owner_choice,
  reportedAt: job.reported_at,
  checkedAt: job.checked_at,
})

/**
 * What I may do on a move job now, under the job rules: offer an option
 * (choose), take it, and mark it done once the guest said yes. An option the
 * guest declined, or any option while they have one to answer, is not offered.
 */
export function moveActions(job: JobRow, me: { personId: string; teamId: string; role: 'admin' | 'central_ops' }, offers: readonly OfferRow[]) {
  const actor: Actor = { kind: 'colleague', personId: me.personId, teamId: me.teamId, role: me.role }
  const allowed = new Set(allowedChanges(asState(job), actor))
  const waitingForGuest = openOfferOf(job, offers) !== null
  return {
    canOffer: (state: OptionState) => allowed.has('choose') && !waitingForGuest && state !== 'declined' && state !== 'offered',
    canTake: allowed.has('take'),
    canMarkDone: allowed.has('stage') && job.status === 'in_progress',
  }
}
