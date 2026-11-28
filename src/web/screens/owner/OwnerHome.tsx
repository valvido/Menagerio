import { Attn, Avatar, ButtonLink, Card, Display, Mono, Pill, TagBrand, Text } from '../../ui'
import type { OwnerState } from './data'
import { greeting, optionsOf, question, repairsNote, requestState, stateLine, telHref, type OwnerRequest, type OwnerUpdate } from './logic'

/** Owner-Home: what needs the owner's written OK, what is for their information, their month and their contact. */
export function OwnerHome({ owner, now, monthName }: { owner: OwnerState; now: Date; monthName: string }) {
  const { data, error } = owner
  const open = data?.requests.filter((r) => r.open && !r.call_asked_at) ?? []
  const others = data?.requests.filter((r) => !open.includes(r)) ?? []

  return (
    <div className="ow-stack-12" style={{ padding: '0 14px 24px' }}>
      <div className="ow-stack-12" style={{ padding: '4px 2px 4px' }}>
        {data?.profile?.company && <TagBrand style={{ alignSelf: 'flex-start' }}>{data.profile.company}</TagBrand>}
        <Display size={32} as="h1">
          {greeting(now, data?.personName ?? null)}
          <span style={{ color: 'var(--color-brand)' }}>.</span>
        </Display>
      </div>

      {error && (
        <Text role="alert" style={{ fontWeight: 600 }}>
          {error}
        </Text>
      )}
      {!data && !error && <Text tone="sec">Loading…</Text>}

      {open.map((r) => (
        <NeedsOk key={r.job_id} request={r} />
      ))}
      {others.map((r) => (
        <Card key={r.job_id} to={`/owner/consent/${r.job_id}`} className="ow-card" aria-label={`${r.title}, ${r.flat}`}>
          <Mono size="sm" className="muted">
            Your answer
          </Mono>
          <span style={{ fontWeight: 500 }}>
            {r.title} · {r.flat}
          </span>
          <Text size="sm" tone="sec">
            {stateLine(requestState(r))}
          </Text>
        </Card>
      ))}

      {data?.updates.map((u) => <ForYourInformation key={u.job_id} update={u} />)}

      {data?.month && (
        <Card className="ow-month" aria-label={`${monthName} in numbers`}>
          <div>
            <Mono size="sm" className="muted">
              {monthName}
            </Mono>
            <div className="disp d-32">{data.month.occupancy_pct}%</div>
            <Text size="xs" tone="sec">
              occupancy · {data.month.flats} {data.month.flats === 1 ? 'flat' : 'flats'}
            </Text>
          </div>
          <div>
            <Mono size="sm" className="muted">
              Repairs
            </Mono>
            <div className="disp d-32">{data.month.repairs}</div>
            <Text size="xs" tone="sec">
              {repairsNote(data.month)}
            </Text>
          </div>
        </Card>
      )}

      {data?.profile?.contact_name && (
        <Card className="ow-row-12" style={{ padding: '14px 16px' }}>
          <Avatar name={data.profile.contact_name} />
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <Text size="sm" style={{ fontWeight: 500 }}>
              {data.profile.contact_name}
            </Text>
            <Text size="xs" tone="sec">
              Your contact · Property Management
            </Text>
          </span>
          {data.profile.contact_phone && (
            <ButtonLink to={telHref(data.profile.contact_phone)} size="sm" label={`Call ${data.profile.contact_name}`}>
              Call
            </ButtonLink>
          )}
        </Card>
      )}
    </div>
  )
}

/** A consent request waiting for the owner: opens the written consent. */
function NeedsOk({ request }: { request: OwnerRequest }) {
  return (
    <Attn as="article" className="ow-card" aria-label={`Needs your written OK: ${request.title}, ${request.flat}`}>
      <Pill tone="needs" style={{ alignSelf: 'flex-start' }}>
        Needs your written OK
      </Pill>
      <span className="disp d-20">
        {request.title} · {request.flat}
      </span>
      <Text size="sm" tone="sec">
        {question(optionsOf(request))}
      </Text>
      <ButtonLink to={`/owner/consent/${request.job_id}`} variant="brand" size="sm" style={{ alignSelf: 'flex-start' }} label={`Review: ${request.title}`}>
        Review
      </ButtonLink>
    </Attn>
  )
}

/** A job on the owner's flats or building, for their information, with the report once there is one. */
function ForYourInformation({ update }: { update: OwnerUpdate }) {
  return (
    <Card as="article" className="ow-card" aria-label={`${update.title}, ${update.place}`}>
      <Mono size="sm" className="muted">
        For your information
      </Mono>
      <span style={{ fontWeight: 500 }}>
        {update.title} · {update.place}
      </span>
      <Text size="sm" tone="sec">
        {update.status === 'done' ? 'Done.' : update.status === 'cancelled' ? 'No longer needed.' : 'We are working on it.'}
      </Text>
      {update.report && (
        <details className="ow-report">
          <summary className="link">Read the report</summary>
          <Text size="sm">{update.report}</Text>
        </details>
      )}
    </Card>
  )
}
