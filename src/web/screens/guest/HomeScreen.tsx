import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router'
import { voice } from '../../voice'
import { Attn, Button, Card, Display, Icon, Mono, Orb, PhoneLayout, Pill, Text } from '../../ui'
import { AGENT_NAME } from './chat'
import type { EventRow } from './chat'
import type { StayState } from './data'
import { apartmentPhoto } from './photos'
import { eventsOf, latestLine, sortRequests, type RequestEvent, type RequestRow } from './requests'
import { datesLabel, dayLabel, phaseLabel, sharedCode, timeLabel, whenLabel } from './stay'

type Props = { top: ReactNode; stay: StayState; events: (EventRow & Pick<RequestEvent, 'case_id' | 'job_id'>)[]; requests: RequestRow[] }

const column: CSSProperties = { display: 'flex', flexDirection: 'column' }

/** Your stay: the apartment, how to get in, the codes and wifi, and the open request. */
export function HomeScreen({ top, stay: { stay, error, reload }, events, requests }: Props) {
  const open = sortRequests(requests).find((r) => r.status !== 'resolved')
  const code = stay && sharedCode(stay)
  const photo = stay && apartmentPhoto(stay.apartment.listingId)
  // The apartment's photo; without one, the inverse surface.
  const hero: CSSProperties = photo
    ? { backgroundImage: `url(${photo})`, backgroundSize: 'cover', backgroundPosition: '35% 40%' }
    : { background: '#121212' }

  return (
    <PhoneLayout scroll="page" header={top} footer={<AgentBar />}>
      <div role={photo ? 'img' : undefined} aria-label={photo ? 'Your apartment' : undefined} style={{ height: 220, flex: 'none', margin: '0 8px', borderRadius: 20, padding: 16, ...column, justifyContent: 'flex-end', ...hero }}>
        {stay && (
          <Pill tone="agent" className="guest-hero-pill">
            {phaseLabel(stay)}
          </Pill>
        )}
      </div>

      <div style={{ padding: '20px 16px 24px', ...column, gap: 20 }}>
        {!stay ? (
          <div style={{ ...column, gap: 12, alignItems: 'flex-start' }} role={error ? 'alert' : 'status'}>
            <Display size={32} as="h1">
              Your stay
            </Display>
            {error === 'signed_out' ? (
              <Text tone="sec">Your session has ended. Please sign in again with your booking code.</Text>
            ) : error ? (
              <>
                <Text tone="sec">We couldn’t load your stay just now.</Text>
                <Button onClick={reload}>Try again</Button>
              </>
            ) : (
              <Text tone="sec">Loading your stay…</Text>
            )}
          </div>
        ) : (
          <>
            <div style={{ ...column, gap: 6, padding: '0 4px' }}>
              <Mono size="sm" className="muted">
                Your stay · {stay.bookingCode}
              </Mono>
              <Display size={32} as="h1">
                {stay.apartment.name}
              </Display>
              <Text size="sm" tone="sec">
                {[stay.apartment.address ?? stay.apartment.city, datesLabel(stay)].filter(Boolean).join(' · ')}
              </Text>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
              <Card as="section" aria-label="Door code" style={{ padding: 16, ...column, gap: 6, borderRadius: 16 }}>
                <Mono size="sm" className="muted">
                  Door code
                </Mono>
                {code ? (
                  <Mono as="p" style={{ fontSize: 22, lineHeight: '28px', letterSpacing: '.12em', margin: 0 }}>
                    {code}
                  </Mono>
                ) : stay.codes.shown ? (
                  <Text size="sm">One code per door, see below</Text>
                ) : stay.phase === 'after' ? (
                  <Text size="sm">Ended at check-out</Text>
                ) : (
                  <Text size="sm">
                    Appears here {stay.codes.validFrom ? whenLabel(stay.codes.validFrom, stay.asOf) : 'at check-in'}
                  </Text>
                )}
              </Card>
              <Card as="section" aria-label="Wi-Fi" style={{ padding: 16, ...column, gap: 4, borderRadius: 16 }}>
                <Mono size="sm" className="muted">
                  Wi-Fi
                </Mono>
                {stay.wifi ? (
                  <>
                    <span style={{ fontSize: 15, fontWeight: 500, overflowWrap: 'anywhere' }}>{stay.wifi.network}</span>
                    {stay.wifi.password && (
                      <Mono size="sm" className="sec" style={{ textTransform: 'none', overflowWrap: 'anywhere' }}>
                        {stay.wifi.password}
                      </Mono>
                    )}
                  </>
                ) : (
                  <Text size="sm">Ask us in the chat</Text>
                )}
              </Card>
            </div>

            {open && (
              <Attn to={`/stay/requests/${open.id}`} style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 12 }}>
                <span
                  aria-hidden="true"
                  style={{ width: 40, height: 40, borderRadius: 12, background: '#121212', color: '#DDF299', display: 'grid', placeItems: 'center', flex: 'none' }}
                >
                  <Icon name="clock" />
                </span>
                <span style={{ ...column, flex: 1, minWidth: 0 }}>
                  <span style={{ fontSize: 15, fontWeight: 500 }}>{open.guest_title ?? 'Your request'}</span>
                  <Text size="sm" tone="sec">
                    {latestLine(open, eventsOf(open, requests, events))}
                  </Text>
                </span>
                <Mono size="sm">Track</Mono>
              </Attn>
            )}

            <section aria-labelledby="quick" style={{ ...column, gap: 8 }}>
              <Mono size="sm" className="muted" style={{ padding: '0 4px' }} id="quick">
                Quick requests
              </Mono>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                {QUICK.map((q) => (
                  <Card key={q.ask} to={`/stay/chat?ask=${q.ask}`} style={{ borderRadius: 16, padding: '14px 12px', ...column, gap: 10 }}>
                    <Icon name={q.icon} />
                    <Text size="sm" style={{ fontWeight: 500 }}>
                      {q.label}
                    </Text>
                  </Card>
                ))}
              </div>
            </section>

            <section aria-labelledby="get-in" style={{ ...column, gap: 8 }}>
              <Mono size="sm" className="muted" style={{ padding: '0 4px' }} id="get-in">
                How to get in
              </Mono>
              <Card as="div" style={{ borderRadius: 16, padding: '4px 16px' }}>
                <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {stay.checkInSteps.map((s, i) => (
                    <li key={`${s.name}-${i}`} style={{ padding: '12px 0', borderTop: i ? '1px solid var(--divider)' : undefined, ...column, gap: 4 }}>
                      <span style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                        <span style={{ fontWeight: 500 }}>
                          {i + 1}. {s.name}
                        </span>
                        {s.code && <Mono aria-label={`Code ${s.code.split('').join(' ')}`}>{s.code}</Mono>}
                      </span>
                      {s.description && (
                        <Text size="sm" tone="sec">
                          {s.description}
                        </Text>
                      )}
                      {s.instructions.map((line) => (
                        <Text key={line} size="sm" tone="sec">
                          {line}
                        </Text>
                      ))}
                    </li>
                  ))}
                </ol>
                {stay.apartment.whereInBuilding && (
                  <Text as="p" size="sm" tone="muted" style={{ margin: '0 0 12px' }}>
                    {stay.apartment.whereInBuilding}
                  </Text>
                )}
              </Card>
            </section>

            <Card as="section" aria-label="Check-out and house guide" style={{ borderRadius: 16, padding: '4px 16px' }}>
              <Row label="Check-in" value={`${dayLabel(stay.checkInAt)}, ${timeLabel(stay.checkInAt)}`} />
              <Row label="Check-out" value={`${dayLabel(stay.checkOutAt)}, ${timeLabel(stay.checkOutAt)}`} />
              {stay.wifi?.where && <Row label="Router" value={stay.wifi.where} />}
              {stay.checkOut.instructions.map((i) => (
                <Row key={i.name} label={i.name} value={i.description} />
              ))}
              {stay.faqs.map((f) => (
                <Row key={f.title} label={f.title} value={f.answer} />
              ))}
            </Card>
          </>
        )}
      </div>
    </PhoneLayout>
  )
}

const QUICK = [
  { ask: 'extend', label: 'Extend stay', icon: 'plus' },
  { ask: 'late-checkout', label: 'Late check-out', icon: 'clock' },
  { ask: 'issue', label: 'Report issue', icon: 'flag' },
] as const

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '12px 0', borderTop: '1px solid var(--divider)' }}>
      <Text size="sm">{label}</Text>
      <Text size="sm" tone="muted" style={{ textAlign: 'right' }}>
        {value}
      </Text>
    </div>
  )
}

/** The agent at the bottom: one slim pill. Tapping it starts talking to Arbio; the round button opens the chat. */
function AgentBar() {
  return (
    <div className="guest-agent-bar">
      <Link
        to="/stay/voice"
        aria-label={`Talk to ${AGENT_NAME}`}
        // Wakes the speaker on this tap, so the browser lets the greeting play.
        onClick={() => voice.prepare()}
        style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}
      >
        <Orb state="listen" size={40} />
        <span style={{ fontSize: 15, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          Something wrong? <span style={{ color: '#939393', fontWeight: 400 }}>Ask {AGENT_NAME}</span>
        </span>
      </Link>
      <Link to="/stay/chat" aria-label="Type instead" className="guest-agent-chat">
        <Icon name="chat" />
      </Link>
    </div>
  )
}
