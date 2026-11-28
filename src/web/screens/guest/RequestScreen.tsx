import { useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { Attn, Button, ButtonLink, Card, Display, Mono, PhoneLayout, Pill, TagBrand, Text } from '../../ui'
import { eventsOf, latestLine, openOfferOn, requestStatus, requestSteps, sortRequests, type OfferRow, type RequestEvent, type RequestRow, type RequestStep } from './requests'
import { dayLabel, timeLabel } from './stay'

type Props = {
  /** The guest app's top bar. */
  top: ReactNode
  requests: RequestRow[]
  events: RequestEvent[]
  loading: boolean
  /** The requests could not be loaded and none are known. */
  failed: boolean
  retry: () => void
}

/** Said instead of "nothing open" when the requests could not be loaded. */
function LoadFailed({ retry }: { retry: () => void }) {
  return (
    <span role="alert" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <Text tone="sec">Couldn’t load your requests.</Text>
      <Button size="sm" variant="ghost" onClick={retry}>
        Try again
      </Button>
    </span>
  )
}

const column: CSSProperties = { display: 'flex', flexDirection: 'column' }

/** All the guest's requests, open ones first. With one open request, its status opens straight away. */
export function RequestsScreen({ top, requests, events, loading, failed, retry }: Props) {
  const sorted = sortRequests(requests)
  return (
    <PhoneLayout scroll="page" header={top}>
      <div style={{ padding: '8px 16px 16px', ...column, gap: 16 }}>
        <Display size={32} as="h1">
          Your requests
        </Display>
        {loading ? (
          <Text tone="muted" role="status">
            Loading…
          </Text>
        ) : failed ? (
          <LoadFailed retry={retry} />
        ) : sorted.length === 0 ? (
          <Card style={{ padding: 20, ...column, gap: 12, alignItems: 'flex-start' }}>
            <Text>Nothing open. If something isn’t right in the apartment, tell us in the chat and you can follow it here.</Text>
            <ButtonLink to="/stay/chat?ask=issue" variant="primary">
              Report an issue
            </ButtonLink>
          </Card>
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, ...column, gap: 8 }}>
            {sorted.map((r) => {
              const status = requestStatus(r.status)
              return (
                <li key={r.id}>
                  <Card to={`/stay/requests/${r.id}`} style={{ padding: 16, ...column, gap: 6 }}>
                    <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <Mono size="sm" className="muted">
                        Request {r.id}
                      </Mono>
                      <Pill tone={status.tone}>{status.label}</Pill>
                    </span>
                    <span style={{ fontWeight: 500 }}>{r.guest_title ?? 'Your request'}</span>
                    <Text size="sm" tone="sec">
                      {latestLine(r, eventsOf(r, requests, events))}
                    </Text>
                  </Card>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </PhoneLayout>
  )
}

type OfferProps = {
  /** The offers on the guest's requests. */
  offers?: OfferRow[]
  /** Sends the guest's yes or no; resolves null when it went through, otherwise why not. */
  answer?: (caseId: string, offerId: string, yes: boolean) => Promise<string | null>
}

/** One request's status: where it stands, the one offer to answer if there is one, and every update since the guest told us. */
export function RequestScreen({ top, requests, events, loading, failed, retry, offers = [], answer }: Props & OfferProps) {
  const { caseId } = useParams()
  const request = requests.find((r) => r.id === caseId)

  const where = (
    <div style={{ padding: '8px 16px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
      <Mono size="sm" className="muted">
        Request {caseId}
      </Mono>
      <Link to="/stay/requests" className="t-sm muted" style={{ textDecoration: 'none' }}>
        All requests
      </Link>
    </div>
  )

  if (!request) {
    return (
      <PhoneLayout scroll="page" header={top}>
        {where}
        <div style={{ padding: '0 16px 16px' }}>
          {failed ? (
            <LoadFailed retry={retry} />
          ) : (
            <Text tone="muted" role="status">
              {loading ? 'Loading…' : 'We couldn’t find this request.'}
            </Text>
          )}
        </div>
      </PhoneLayout>
    )
  }

  const own = eventsOf(request, requests, events)
  const steps = requestSteps(request, own)
  const status = requestStatus(request.status)
  const now = steps.find((s) => s.state === 'now')

  return (
    <PhoneLayout scroll="page" header={top}>
      {where}
      <div style={{ padding: '0 16px 16px', ...column, gap: 16, flex: 1 }}>
        <Attn style={{ padding: 20, ...column, gap: 8 }}>
          <TagBrand style={{ alignSelf: 'flex-start' }}>{status.label}</TagBrand>
          <Display size={32} as="h1">
            {request.guest_title ?? 'Your request'}
          </Display>
          <Text size="sm" tone="sec">
            {request.status === 'resolved'
              ? `Done ${dayLabel(request.resolved_at)}, ${timeLabel(request.resolved_at)}`
              : (now?.title ?? latestLine(request, own))}
          </Text>
        </Attn>

        {(() => {
          const offer = openOfferOn(request.id, offers)
          return offer && answer ? <OfferCard key={offer.id} offer={offer} answer={(yes) => answer(request.id, offer.id, yes)} /> : null
        })()}

        <ol aria-label="Updates" style={{ listStyle: 'none', margin: 0, padding: '4px 4px 0', ...column }}>
          {steps.map((s, i) => (
            <Step key={`${s.title}-${i}`} step={s} last={i === steps.length - 1} />
          ))}
        </ol>

        <div style={{ marginTop: 'auto', display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
          <ButtonLink to="/stay/chat" variant="ghost">
            Back to chat
          </ButtonLink>
          <ButtonLink to="/stay/chat?ask=person" variant="ghost">
            Talk to a person
          </ButtonLink>
        </div>
      </div>
    </PhoneLayout>
  )
}

function Step({ step, last }: { step: RequestStep; last: boolean }) {
  const fill = step.state === 'done' ? 'var(--text-default)' : step.state === 'now' ? 'var(--color-brand)' : 'transparent'
  const ring = step.state === 'todo' ? 'var(--text-muted)' : 'var(--text-default)'
  return (
    <li
      aria-current={step.state === 'now' ? 'step' : undefined}
      style={{ display: 'grid', gridTemplateColumns: '24px 1fr auto', gap: 12, minHeight: 52 }}
    >
      <span aria-hidden="true" style={{ ...column, alignItems: 'center' }}>
        <span style={{ width: 16, height: 16, borderRadius: '50%', marginTop: 2, background: fill, boxShadow: `inset 0 0 0 1.5px ${ring}` }} />
        {!last && <span style={{ flex: 1, width: 1.5, background: step.state === 'done' ? 'var(--text-default)' : 'var(--divider)', margin: '4px 0' }} />}
      </span>
      <span style={{ ...column, paddingBottom: 12 }}>
        <span style={{ fontWeight: step.state === 'now' ? 500 : 400, color: step.state === 'todo' ? 'var(--text-muted)' : undefined }}>
          {step.title}
          {step.state === 'todo' && <span className="ui-vh"> (still to come)</span>}
        </span>
        {step.detail && (
          <Text size="xs" tone="muted">
            {step.detail}
          </Text>
        )}
      </span>
      <Text size="xs" tone="muted">
        {step.state === 'now' ? 'now' : step.at ? timeLabel(step.at) : ''}
      </Text>
    </li>
  )
}

/**
 * The one option we offer the guest (data/HOW_WE_WORK.md §10): what it is,
 * any downgrade said plainly, by when to answer, and yes or no. No answer
 * changes nothing.
 */
function OfferCard({ offer, answer }: { offer: OfferRow; answer: (yes: boolean) => Promise<string | null> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const reply = async (yes: boolean) => {
    setBusy(true)
    setError(null)
    setError(await answer(yes))
    setBusy(false)
  }
  return (
    <Card as="section" aria-labelledby={`offer-${offer.id}`} style={{ padding: 20, ...column, gap: 10 }}>
      <Mono size="sm" className="muted">
        One option for you
      </Mono>
      <Display size={24} as="h2" id={`offer-${offer.id}`}>
        {offer.title}
      </Display>
      <Text>{offer.details}</Text>
      {offer.downgrade && <Text style={{ fontWeight: 600 }}>Please note: {offer.downgrade}</Text>}
      <Text size="sm" tone="sec">
        Please answer by {timeLabel(offer.answer_by)}. If we do not hear from you, nothing changes.
      </Text>
      {error && (
        <Text role="alert" style={{ fontWeight: 600 }}>
          {error}
        </Text>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
        <Button variant="primary" disabled={busy} onClick={() => void reply(true)}>
          Yes, I accept
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => void reply(false)}>
          No, thank you
        </Button>
      </div>
    </Card>
  )
}
