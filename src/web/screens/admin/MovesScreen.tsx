import { useState } from 'react'
import { useParams } from 'react-router'
import type { JobChange } from '../../../domain/events'
import { teamLabel } from '../../../domain/teams'
import { ApiError, send } from '../../api'
import { useLive } from '../../live'
import { Attn, Button, Card, Display, Mono, Panel, Pill, Text, UrgencyPill } from '../../ui'
import { useAdmin, type AdminData } from './data'
import { moveActions, moveStage, movesFor, openOfferOf, optionStates, type OfferRow, type OptionState } from './logic/moves'
import type { JobRow } from './logic/jobs'
import { clockTime, dueLabel } from './logic/time'

const STATE: Record<OptionState, { label: string; tone: 'progress' | 'wait' | 'done' | 'needs' } | null> = {
  available: null,
  offered: { label: 'Offered, waiting for the guest', tone: 'wait' },
  accepted: { label: 'The guest said yes', tone: 'done' },
  declined: { label: 'The guest said no', tone: 'needs' },
  expired: { label: 'No answer in time', tone: 'needs' },
  withdrawn: { label: 'Withdrawn', tone: 'wait' },
}

const ERRORS: Record<ApiError['reason'], string> = {
  forbidden: 'That is not possible any more.',
  signed_out: 'Your session has ended. Sign in again.',
  unavailable: 'The server could not be reached. Try again.',
  invalid: 'That did not go through.',
}

/**
 * Moves (design/screens/COps-Calendar, "Relocations"): the requests for
 * another place to stay handed to my team. Central Ops chooses the one option
 * the guest gets; Guest Experience sends the refunds guests said yes to.
 */
export function MovesScreen() {
  const data = useAdmin()
  const { jobId } = useParams()
  const offers = useLive('offers', { order: { column: 'created_at' } }).rows
  const moves = movesFor(data.jobs, data.me.teamId)
  const selected = moves.find((j) => j.id === jobId) ?? moves[0]
  const team = data.people.get(data.me.teamId)

  return (
    <>
      <header className="adm-head">
        <div className="adm-stack-8">
          <Mono size="sm" className="muted">
            {team ? teamLabel(team.name) : ''} · one option to the guest at a time · no answer is not a yes
          </Mono>
          <Display size={48} as="h1">
            Moves
          </Display>
        </div>
      </header>
      {moves.length === 0 ? (
        <Text tone="sec">{data.loading ? 'Loading…' : 'Nothing is waiting for you.'}</Text>
      ) : (
        <div className="adm-split">
          <nav aria-label="Moves waiting" className="adm-side">
            {moves.map((job) => {
              const stay = job.reservation_resource_id ? data.stays.get(job.reservation_resource_id) : undefined
              return (
                <Panel key={job.id} to={`/admin/moves/${job.id}`} className="adm-job" aria-current={job.id === selected?.id ? 'true' : undefined}>
                  <span className="adm-between">
                    <UrgencyPill urgency={job.urgency} />
                    <Mono size="sm" className="muted">
                      {job.id}
                    </Mono>
                  </span>
                  <span style={{ fontWeight: 500 }}>{stay?.guestName ?? job.title}</span>
                  <Text size="xs" tone="muted">
                    {stay?.unitName ?? ''} · {moveStage(job)}
                  </Text>
                </Panel>
              )
            })}
          </nav>
          {selected && <Move key={selected.id} job={selected} offers={offers} data={data} />}
        </div>
      )}
    </>
  )
}

function Move({ job, offers, data }: { job: JobRow; offers: OfferRow[]; data: AdminData }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const stay = job.reservation_resource_id ? data.stays.get(job.reservation_resource_id) : undefined
  const actions = moveActions(job, data.me, offers)
  const open = openOfferOf(job, offers)
  const states = optionStates(job, offers)
  const holder = job.held_by_id ? data.people.get(job.held_by_id)?.name : null

  async function change(change: JobChange) {
    setBusy(true)
    setError(null)
    try {
      const outcome = await send({ type: 'job.changed', jobId: job.id, change })
      if (outcome.refused) setError(outcome.refused.reason)
    } catch (e) {
      setError(e instanceof ApiError ? ERRORS[e.reason] : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card as="section" aria-label={`${job.id}: ${job.title}`} className="adm-wide" style={{ padding: 24 }}>
      <div className="adm-stack-8">
        <Mono size="sm" className="muted">
          {job.id} · {dueLabel(new Date(job.due_at), data.now)}
        </Mono>
        <Display size={32} as="h2">
          {stay ? `${stay.guestName} · ${stay.unitName}` : job.title}
        </Display>
        {stay && (
          <Text tone="sec">
            Booked until {stay.departure} · {stay.channel} {stay.bookingCode}
          </Text>
        )}
        {job.details && <Text>{job.details}</Text>}
      </div>

      {error && (
        <Text role="alert" style={{ fontWeight: 600 }}>
          {error}
        </Text>
      )}

      {open && (
        <Attn as="section" aria-label="Waiting for the guest" className="adm-stack-4" style={{ padding: 16 }}>
          <Text style={{ fontWeight: 600 }}>Offered: {open.title}</Text>
          <Text size="sm">The guest answers yes or no by {clockTime(open.answer_by)}. No answer is not a yes: nothing is booked or cancelled.</Text>
        </Attn>
      )}

      <section aria-label="Options" className="adm-stack-8">
        <Display size={20} as="h3">
          {job.waiting_for === 'decision' ? 'Choose the one option the guest gets' : 'Options'}
        </Display>
        {states.map(({ option, state }) => {
          const look = STATE[state]
          return (
            <Panel as="article" key={option.id} aria-label={option.label} className="adm-job">
              <div className="adm-between">
                <Text style={{ fontWeight: 600 }}>{option.label}</Text>
                {option.costEur !== undefined && <Text size="sm">{option.costEur} €</Text>}
              </div>
              {option.offer && (
                <div className="adm-stack-2">
                  <Text size="sm">The guest reads: “{option.offer.title}. {option.offer.details}”</Text>
                  {option.offer.downgrade && (
                    <Text size="sm" style={{ fontWeight: 600 }}>
                      Downgrade, said plainly: {option.offer.downgrade}
                    </Text>
                  )}
                </div>
              )}
              <div className="adm-between">
                {look ? <Pill tone={look.tone}>{look.label}</Pill> : <span />}
                {actions.canOffer(state) && (
                  <Button size="sm" variant="primary" disabled={busy} onClick={() => void change({ kind: 'choose', optionId: option.id })}>
                    Offer this to the guest
                  </Button>
                )}
              </div>
            </Panel>
          )
        })}
      </section>

      {job.status === 'in_progress' && (
        <section aria-label="Carry it out" className="adm-stack-8">
          <Text size="sm">
            {job.decision === 'refund' ? 'The guest said yes to the refund. Send it, then tell the guest.' : 'The guest said yes. Book it, then tell the guest.'} Held by{' '}
            {holder ?? 'nobody yet'}.
          </Text>
          <div className="adm-row-8 adm-wrap">
            {actions.canTake && (
              <Button size="sm" disabled={busy} onClick={() => void change({ kind: 'take' })}>
                Take this job
              </Button>
            )}
            {actions.canMarkDone && (
              <Button size="sm" variant="primary" disabled={busy} onClick={() => void change({ kind: 'stage', stage: 'done' })}>
                {job.decision === 'refund' ? 'Refund sent: tell the guest' : 'Booked: tell the guest'}
              </Button>
            )}
          </div>
        </section>
      )}
      <Text size="xs" tone="muted">
        Guest Communication keeps talking to the guest and sees every step on the case.
      </Text>
    </Card>
  )
}
