import { useParams } from 'react-router'
import type { JobChange } from '../../../domain/events'
import { Attn, Button, Card, Display, Mono, Panel, Text, UrgencyPill } from '../../ui'
import { nameOf, placeOf, useManagement, type CaseRow, type ManagementData } from './data'
import { ManagementDesk, Quiet } from './layouts'
import { allowedFor, decisionOptionsOf, decisionsFor, type JobRow } from './logic/jobs'
import { dayTime, dueLabel } from './logic/time'
import { useJobChange } from './useJobChange'

/** Decisions (PM-Desk): the jobs waiting for my team to choose, with the options the agent prepared, and the owner's consent. */
export function DecisionsScreen() {
  const data = useManagement()
  const { jobId } = useParams()
  const waiting = decisionsFor(data.jobs, data.me.teamId)
  const selected = waiting.find((j) => j.id === jobId) ?? waiting[0]

  return (
    <ManagementDesk>
      <div className="mg-stack-16" style={{ padding: 'clamp(16px, 3vw, 32px)' }}>
        <div className="mg-stack-4">
          <Mono size="sm" className="muted">
            {data.me.teamName}
          </Mono>
          <Display size={48} as="h1">
            Decisions
          </Display>
        </div>
        {waiting.length === 0 ? (
          !data.error && <Quiet>{data.loading ? 'Loading…' : 'Nothing is waiting for you.'}</Quiet>
        ) : (
          <div className="mg-desk">
            <nav aria-label="Waiting for you" className="mg-desk-list">
              {waiting.map((job) => (
                <Panel
                  key={job.id}
                  to={`/management/decisions/${job.id}`}
                  className="mg-card mg-item"
                  aria-current={job.id === selected?.id ? 'true' : undefined}
                >
                  <span className="mg-between">
                    <UrgencyPill urgency={job.urgency} />
                    <Mono size="sm" className="muted">
                      {job.id}
                    </Mono>
                  </span>
                  <span className="mg-strong">{job.title}</span>
                  <Text size="xs" tone="muted">
                    {placeOf(job, data.places).label} · {job.waiting_for === 'owner_consent' ? 'owner’s consent' : 'choose an option'}
                  </Text>
                </Panel>
              ))}
            </nav>
            {selected && <Decision key={selected.id} job={selected} data={data} />}
          </div>
        )}
      </div>
    </ManagementDesk>
  )
}

function Decision({ job, data }: { job: JobRow; data: ManagementData }) {
  const changer = useJobChange()
  const allowed = allowedFor(job, data.me)
  const options = decisionOptionsOf(job) ?? []
  const chosen = options.find((o) => o.id === job.decision)
  const ownerChose = job.owner_consent === 'given' ? options.find((o) => o.id === job.owner_choice) : undefined
  const place = placeOf(job, data.places)
  const cases = (data.casesOfJob.get(job.id) ?? []).map((id) => data.cases.get(id)).filter((c): c is CaseRow => c !== undefined)
  const act = (change: JobChange) => void changer.change(job.id, change)

  return (
    <Card as="section" aria-label={`${job.id}: ${job.title}`} className="mg-desk-detail">
      <div className="mg-stack-8">
        <Mono size="sm" className="muted">
          {job.id} · {cases.length ? `case ${cases.map((c) => c.id).join(', ')}` : 'no case'} · {dueLabel(job.due_at, data.now)}
        </Mono>
        <Display size={32} as="h2">
          {job.title}
        </Display>
        <Text tone="sec">
          {place.label}
          {place.detail && ` · ${place.detail}`}
        </Text>
        {job.details && <Text>{job.details}</Text>}
      </div>

      {changer.error && (
        <Text role="alert" style={{ fontWeight: 600 }}>
          {changer.error}
        </Text>
      )}

      {job.waiting_for === 'decision' && (
        <section className="mg-stack-12" aria-label="Options">
          {job.owner_consent === 'refused' && <Text style={{ fontWeight: 600 }}>The owner refused the last choice. Choose again.</Text>}
          {ownerChose && (
            <Attn as="section" className="mg-card" aria-label="The owner’s answer">
              <Text className="mg-strong">The owner chose “{ownerChose.label}” in writing</Text>
              <Text size="xs" tone="muted">
                Signed {job.owner_signed_as}
                {job.owner_consent_at && `, ${dayTime(job.owner_consent_at)}`}. Choosing it needs no further consent.
              </Text>
            </Attn>
          )}
          {options.length === 0 ? (
            <Text tone="sec">The agent prepared no options for this job.</Text>
          ) : (
            <div className="mg-options">
              {options.map((o) => (
                <Panel as="article" key={o.id} aria-label={o.label} className="mg-card">
                  <Text className="mg-strong">{o.label}</Text>
                  {o.when && <Text size="sm">{dayTime(o.when)}</Text>}
                  {o.costEur !== undefined && <Text size="sm">{o.costEur} €</Text>}
                  <Text size="xs" tone="muted">
                    {o.id === ownerChose?.id ? 'The owner chose this' : o.needsOwnerConsent ? 'The owner must agree in writing' : 'No owner consent needed'}
                  </Text>
                  {allowed.has('choose') && (
                    <Button variant="primary" size="sm" disabled={changer.busy} onClick={() => act({ kind: 'choose', optionId: o.id })} style={{ marginTop: 8 }}>
                      Choose
                    </Button>
                  )}
                </Panel>
              ))}
            </div>
          )}
          {allowed.has('askOwner') && !ownerChose && (
            <div className="mg-row-8 mg-wrap">
              <Button size="sm" disabled={changer.busy} onClick={() => act({ kind: 'askOwner' })}>
                Ask the owner
              </Button>
              <Text size="xs" tone="muted">
                The owner chooses among these options in writing, in the owner app.
              </Text>
            </div>
          )}
        </section>
      )}

      {job.waiting_for === 'owner_consent' && (
        <Attn as="section" aria-label="Owner’s consent" className="mg-card">
          <Text className="mg-strong">Waiting for the owner’s consent in writing</Text>
          {chosen && <Text size="sm">Chosen: {chosen.label}</Text>}
          {job.owner_consent_at && (
            <Text size="xs" tone="muted">
              Asked {dayTime(job.owner_consent_at)}
            </Text>
          )}
          {job.owner_call_asked_at && (
            <Text size="sm" style={{ fontWeight: 600 }}>
              {job.owner_signed_as} asks you to call before deciding ({dayTime(job.owner_call_asked_at)}).
            </Text>
          )}
          {allowed.has('ownerConsent') && (
            <div className="mg-row-8 mg-wrap" style={{ marginTop: 8 }}>
              <Button variant="primary" size="sm" disabled={changer.busy} onClick={() => act({ kind: 'ownerConsent', consent: 'given' })}>
                Owner agreed
              </Button>
              <Button size="sm" disabled={changer.busy} onClick={() => act({ kind: 'ownerConsent', consent: 'refused' })}>
                Owner refused
              </Button>
            </div>
          )}
        </Attn>
      )}

      <section className="mg-stack-8" aria-label="Who">
        <Text size="sm">Held by {job.held_by_id === data.me.personId ? 'you' : (nameOf(data.people, job.held_by_id) ?? 'nobody yet')}</Text>
        {job.dispatched_to_id && (
          <Text size="sm">
            Dispatched to {nameOf(data.people, job.dispatched_to_id)}
            {job.booked_for && ` · booked for ${dayTime(job.booked_for)}`}
          </Text>
        )}
      </section>

      {cases.length > 0 && (
        <section className="mg-stack-8" aria-label="Guest side">
          <Display size={20} as="h3">
            Guest side
          </Display>
          {cases.map((c) => (
            <Panel key={c.id} className="mg-card" aria-label={`Case ${c.id}`}>
              <Text className="mg-strong">
                {c.id} · {c.title}
              </Text>
              {c.handover_note && <Text size="sm">{c.handover_note}</Text>}
              <Text size="xs" tone="muted">
                Guest Communication keeps talking to the guest. Don’t promise times you haven’t booked.
              </Text>
            </Panel>
          ))}
        </section>
      )}
    </Card>
  )
}
