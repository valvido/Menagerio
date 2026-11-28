import { useState } from 'react'
import { useParams } from 'react-router'
import type { JobChange } from '../../../domain/events'
import { ApiError, send } from '../../api'
import { Attn, Button, Card, Display, Mono, Panel, Pill, Text, UrgencyPill } from '../../ui'
import './moves.css'
import { moveActions, moveStage, movesFor, openOfferOf, optionStates, type JobRow, type OfferRow, type OptionState } from './moves'

/** The stay a move job is for, as the desk shows it. */
export type MoveStayRow = { guestName: string; unitName: string; departure: string; channel: string; bookingCode: string }

export type MovesDeskProps = {
  me: { personId: string; teamId: string; role: 'admin' | 'central_ops' }
  teamName: string
  jobs: readonly JobRow[]
  offers: OfferRow[]
  stays: Map<string, MoveStayRow>
  /** A colleague's name, when this desk may read people. */
  nameOf?: (personId: string) => string | undefined
  now: Date
  loading: boolean
  /** Where the desk lives, e.g. /central-ops/moves. */
  basePath: string
}

const TIME = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' })
const clockTime = (at: string) => TIME.format(new Date(at))
const dueLabel = (due: Date, now: Date) => {
  const minutes = Math.round((due.getTime() - now.getTime()) / 60_000)
  return minutes < 0 ? `overdue since ${clockTime(due.toISOString())}` : `due ${clockTime(due.toISOString())}`
}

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
 * The Moves desk (design/screens/COps-Calendar, "Relocations"): the requests for
 * another place to stay handed to my team. Central Ops chooses the one option
 * the guest gets; Guest Experience sends the refunds guests said yes to.
 */
export function MovesDesk(props: MovesDeskProps) {
  const { me, stays, basePath } = props
  const { jobId } = useParams()
  const moves = movesFor(props.jobs, me.teamId)
  const selected = moves.find((j) => j.id === jobId) ?? moves[0]

  return (
    <div className="mv-desk">
      <header className="mv-head">
        <div className="mv-stack-8">
          <Mono size="sm" className="muted">
            {props.teamName} · one option to the guest at a time · no answer is not a yes
          </Mono>
          <Display size={48} as="h1">
            Moves
          </Display>
        </div>
      </header>
      {moves.length === 0 ? (
        <Text tone="sec">{props.loading ? 'Loading…' : 'Nothing is waiting for you.'}</Text>
      ) : (
        <div className="mv-split">
          <nav aria-label="Moves waiting" className="mv-side">
            {moves.map((job) => {
              const stay = job.reservation_resource_id ? stays.get(job.reservation_resource_id) : undefined
              return (
                <Panel key={job.id} to={`${basePath}/${job.id}`} className="mv-job" aria-current={job.id === selected?.id ? 'true' : undefined}>
                  <span className="mv-between">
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
          {selected && <Move key={selected.id} job={selected} {...props} />}
        </div>
      )}
    </div>
  )
}

function Move({ job, offers, stays, me, now, nameOf }: { job: JobRow } & MovesDeskProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const stay = job.reservation_resource_id ? stays.get(job.reservation_resource_id) : undefined
  const actions = moveActions(job, me, offers)
  const open = openOfferOf(job, offers)
  const states = optionStates(job, offers)
  const holder = !job.held_by_id ? null : job.held_by_id === me.personId ? 'you' : (nameOf?.(job.held_by_id) ?? 'a colleague')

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
    <Card as="section" aria-label={`${job.id}: ${job.title}`} className="mv-wide" style={{ padding: 24 }}>
      <div className="mv-stack-8">
        <Mono size="sm" className="muted">
          {job.id} · {dueLabel(new Date(job.due_at), now)}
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
        <Attn as="section" aria-label="Waiting for the guest" className="mv-stack-4" style={{ padding: 16 }}>
          <Text style={{ fontWeight: 600 }}>Offered: {open.title}</Text>
          <Text size="sm">The guest answers yes or no by {clockTime(open.answer_by)}. No answer is not a yes: nothing is booked or cancelled.</Text>
        </Attn>
      )}

      <section aria-label="Options" className="mv-stack-8">
        <Display size={20} as="h3">
          {job.waiting_for === 'decision' ? 'Choose the one option the guest gets' : 'Options'}
        </Display>
        {states.map(({ option, state }) => {
          const look = STATE[state]
          return (
            <Panel as="article" key={option.id} aria-label={option.label} className="mv-job">
              <div className="mv-between">
                <Text style={{ fontWeight: 600 }}>{option.label}</Text>
                {option.costEur !== undefined && <Text size="sm">{option.costEur} €</Text>}
              </div>
              {option.offer && (
                <div className="mv-stack-2">
                  <Text size="sm">The guest reads: “{option.offer.title}. {option.offer.details}”</Text>
                  {option.offer.downgrade && (
                    <Text size="sm" style={{ fontWeight: 600 }}>
                      Downgrade, said plainly: {option.offer.downgrade}
                    </Text>
                  )}
                </div>
              )}
              <div className="mv-between">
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
        <section aria-label="Carry it out" className="mv-stack-8">
          <Text size="sm">
            {job.decision === 'refund' ? 'The guest said yes to the refund. Send it, then tell the guest.' : 'The guest said yes. Book it, then tell the guest.'} Held by{' '}
            {holder ?? 'nobody yet'}.
          </Text>
          <div className="mv-row-8 mv-wrap">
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
