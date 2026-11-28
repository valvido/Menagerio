import { useMemo, useState } from 'react'
import {
  buildCalendar,
  calendarDays,
  channelName,
  doubleBookings,
  findClashes,
  firstName,
  needsYou,
  relocationDraft,
  relocationNights,
  replacementsFor,
  RELOCATION_MESSAGE_MAX,
  type Bar,
  type CalendarBooking,
  type Clash,
  type NeedsYouItem,
} from '../../../domain/calendar'
import { berlinDate } from '../../../domain/time'
import { ApiError, send, useServerNow } from '../../api'
import { useLiveQuery } from '../../live'
import { useSession } from '../../session'
import { Attn, Button, ButtonLink, Card, ChoiceCard, Chip, Display, Mono, Pill, Text, TextArea } from '../../ui'
import { loadCalendar, type CalendarData } from './calendarData'
import './calendar.css'

/** How many days the calendar shows, from today. */
const DAYS = 11
const CITIES = [null, 'Berlin', 'Vienna'] as const

const DATE = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })
const shortDate = (date: string) => DATE.format(new Date(`${date}T12:00:00Z`))
const range = (from: string, to: string) => `${shortDate(from)} to ${shortDate(to)}`

const ERRORS: Record<ApiError['reason'], string> = {
  forbidden: 'That is not possible any more.',
  signed_out: 'Your session has ended. Sign in again.',
  unavailable: 'The server could not be reached. Try again.',
  invalid: 'That did not go through.',
}

/**
 * The Central Ops calendar (design/screens/COps-Calendar, plan package 19):
 * every flat and booking for Berlin and Vienna, the double bookings both
 * guests paid for, relocations other teams asked for, and extensions the agent
 * could not book. Relocate holds a free flat for the guest who moves and tells
 * them in their chat; the rules are in src/domain/calendar and src/domain/moves.
 */
export function CalendarScreen() {
  const { session } = useSession()
  const enabled = session?.role === 'central_ops'
  const now = useServerNow()
  const today = berlinDate(now)
  const data = useLiveQuery(`central-ops-calendar:${today}`, () => loadCalendar(today), [{ table: 'jobs' }, { table: 'offers' }], enabled)
  const [city, setCity] = useState<(typeof CITIES)[number]>(null)
  const [relocating, setRelocating] = useState<string | null>(null)

  const view = useMemo(() => {
    if (!data.value) return null
    const input = { ...data.value, window: { from: today, days: DAYS }, today }
    return {
      days: calendarDays(today, DAYS, today),
      rows: buildCalendar({ ...input, city }),
      items: needsYou(input),
      thisWeek: doubleBookings(findClashes(input.bookings, today), today).length,
    }
  }, [data.value, today, city])

  if (!enabled) return null
  const relocate = view?.items.find((i): i is Extract<NeedsYouItem, { kind: 'double_booking' }> => i.kind === 'double_booking' && i.key === relocating)

  return (
    <div className="cal-page">
      <section className="cal-main" aria-labelledby="cal-title">
        <div className="cal-head">
          <div className="cal-stack-6">
            <Mono size="sm" className="muted">
              Daily check · both guests paid
            </Mono>
            <Display size={40} as="h1" id="cal-title">
              {view ? `${view.thisWeek === 0 ? 'No' : view.thisWeek} double booking${view.thisWeek === 1 ? '' : 's'} this week` : 'Calendar'}
            </Display>
          </div>
          <div className="cal-row-6" role="group" aria-label="City">
            {CITIES.map((c) => (
              <Chip key={c ?? 'all'} shape="pill" size="sm" selected={city === c} onClick={() => setCity(c)}>
                {c ?? 'Berlin + Vienna'}
              </Chip>
            ))}
          </div>
        </div>

        {data.error && (
          <Text role="alert" style={{ fontWeight: 600 }}>
            The calendar could not be loaded: {data.error}
          </Text>
        )}
        {!view ? (
          <Text tone="sec">{data.loading ? 'Loading…' : 'Nothing to show.'}</Text>
        ) : (
          <>
            <Card className="cal-card">
              <div className="cal-grid" style={{ ['--cal-days' as string]: DAYS }}>
                <div className="cal-days" aria-hidden="true">
                  <span className="cal-flat" />
                  {view.days.map((d) => (
                    <span key={d.date} className={`mono-sm cal-day${d.today ? ' cal-today' : ''}`}>
                      {d.label}
                    </span>
                  ))}
                </div>
                <ul className="cal-rows" aria-label={`Flats and bookings, ${range(today, view.days[DAYS - 1].date)}`}>
                  {view.rows.map(({ flat, bars }) => (
                    <li key={flat.unitId} className="cal-line">
                      <span className="t-sm cal-flat">{flat.name}</span>
                      <span className="cal-track">
                        {bars.length === 0 && <span className="ui-vh">free</span>}
                        {bars.map((bar) => (
                          <BarView key={bar.id} bar={bar} twoLanes={bars.some((b) => b.lane === 1)} />
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </Card>
            <div className="t-xs sec cal-legend" aria-label="Legend">
              <span>■ booked</span>
              <span className="cal-legend-clash">■ clash</span>
              <span>▭ asked, not booked</span>
              <span>▮ move requested</span>
              <span className="cal-legend-new">new today</span>
            </div>
          </>
        )}
      </section>

      <aside className="cal-aside" aria-label="Needs you">
        <Mono size="sm" className="muted">
          Needs you
        </Mono>
        {view && view.items.length === 0 && <Text tone="sec">Nothing is waiting for you.</Text>}
        {view?.items.map((item) => (
          <NeedsYouCard key={item.key} item={item} open={relocating === item.key} onRelocate={() => setRelocating(relocating === item.key ? null : item.key)} />
        ))}
        {relocate && data.value && (
          <Relocate key={relocate.key} clash={relocate.clash} data={data.value} today={today} onDone={data.reload} />
        )}
      </aside>
    </div>
  )
}

function BarView({ bar, twoLanes }: { bar: Bar; twoLanes: boolean }) {
  return (
    <span
      className={`t-xs cal-bar cal-${bar.mark}${twoLanes ? ` cal-lane-${bar.lane}` : ''}`}
      style={{ ['--start' as string]: bar.start, ['--end' as string]: bar.end }}
      title={bar.title}
    >
      <span aria-hidden="true">{bar.label}</span>
      <span className="ui-vh">{bar.title}</span>
    </span>
  )
}

function who(b: CalendarBooking) {
  return `${b.guestName} (${channelName(b.channel)}, ${range(b.arrival, b.departure)})`
}

function NeedsYouCard({ item, open, onRelocate }: { item: NeedsYouItem; open: boolean; onRelocate: () => void }) {
  switch (item.kind) {
    case 'double_booking': {
      const [a, b] = item.clash.bookings
      return (
        <Attn as="article" className="cal-item" aria-label={`Double booking: ${item.flat?.name ?? item.clash.unitId}`}>
          <Pill tone="urgent">Double booking</Pill>
          <span style={{ fontWeight: 500 }}>{item.flat?.name ?? item.clash.unitId}</span>
          <Text size="sm" tone="sec">
            {who(a)} and {who(b)} both paid. Hold a replacement before telling anyone.
          </Text>
          {item.move ? (
            <ButtonLink size="sm" to={`/central-ops/moves/${item.move.jobId}`}>
              {item.move.status === 'waiting' && item.move.waitingFor === 'guest' ? 'Held: waiting for the guest' : `Move under way: ${item.move.jobId}`}
            </ButtonLink>
          ) : (
            <Button size="sm" variant="brand" aria-expanded={open} onClick={onRelocate}>
              {open ? 'Close' : 'Find replacement'}
            </Button>
          )}
        </Attn>
      )
    }
    case 'move':
      return (
        <Card as="article" className="cal-item" aria-label={`Move requested: ${item.booking?.guestName ?? item.move.title}`}>
          <Pill tone="wait">Move requested</Pill>
          <span style={{ fontWeight: 500 }}>{item.flat?.name ?? item.move.title}</span>
          <Text size="sm" tone="sec">
            {item.move.details ?? item.move.title}
          </Text>
          <ButtonLink size="sm" to={`/central-ops/moves/${item.move.jobId}`}>
            Choose an option
          </ButtonLink>
        </Card>
      )
    case 'extension':
      return (
        <Card as="article" className="cal-item" aria-label={`Extension asked: ${item.booking?.guestName ?? item.ask.reservationId}`}>
          <Pill tone="needs">Extension asked</Pill>
          <span style={{ fontWeight: 500 }}>{item.flat?.name ?? ''}</span>
          <Text size="sm" tone="sec">
            {item.booking ? `${item.booking.guestName} stays until ${shortDate(item.booking.departure)}` : 'A guest'}
            {item.ask.until ? ` and asks to stay until ${shortDate(item.ask.until)}` : ' and asks to stay longer'}. {item.ask.summary}.
          </Text>
          <Text size="xs" tone="muted">
            Guest Communication has the case ({item.ask.caseId}).
          </Text>
        </Card>
      )
  }
}

/**
 * Relocate one guest of a double booking: who moves (the booking made last,
 * by default), a free flat in Arbio's order, and the agent's draft to the
 * guest. "Hold and tell" holds the flat and tells the guest in one go.
 */
function Relocate({ clash, data, today, onDone }: { clash: Clash; data: CalendarData; today: string; onDone: () => void }) {
  const [movingId, setMovingId] = useState(clash.moves.reservationId)
  const moving = clash.bookings.find((b) => b.reservationId === movingId) ?? clash.moves
  const replacements = replacementsFor({ booking: moving, flats: data.flats, bookings: data.bookings, holds: data.holds, today })
  const [unitId, setUnitId] = useState<string | null>(null)
  const chosen = replacements.find((r) => r.flat.unitId === unitId) ?? replacements[0]
  const nights = relocationNights(moving, today)
  const ownFlat = data.flats.find((f) => f.unitId === clash.unitId)
  const draft = nights ? relocationDraft({ guestName: moving.guestName, flatName: ownFlat?.name ?? 'Your apartment', nights, reason: 'double_booking' }) : ''
  const [edited, setEdited] = useState<{ for: string; text: string } | null>(null)
  const message = edited?.for === movingId ? edited.text : draft
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [held, setHeld] = useState<{ jobId: string | undefined; flat: string; guest: string } | null>(null)

  async function hold() {
    if (!chosen) return
    setBusy(true)
    setError(null)
    try {
      const outcome = await send({ type: 'move.held', reservationId: moving.reservationId, unitId: chosen.flat.unitId, reason: 'double_booking', message: message.trim() })
      if (outcome.refused) setError(outcome.refused.reason)
      else {
        setHeld({ jobId: outcome.changed.jobs[0], flat: chosen.flat.name, guest: firstName(moving.guestName) })
        onDone()
      }
    } catch (e) {
      setError(e instanceof ApiError ? ERRORS[e.reason] : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }

  if (held) {
    return (
      <Card as="section" className="cal-item" aria-label="Replacement held" role="status">
        <Text style={{ fontWeight: 600 }}>
          {held.flat} is held. {held.guest} is told in their chat and answers yes or no on their request.
        </Text>
        {held.jobId && (
          <ButtonLink size="sm" to={`/central-ops/moves/${held.jobId}`}>
            Follow it on Moves
          </ButtonLink>
        )}
      </Card>
    )
  }

  return (
    <Card as="section" className="cal-item cal-relocate" aria-labelledby="relocate-title">
      <Display size={20} as="h2" id="relocate-title">
        Relocate · {ownFlat?.name ?? clash.unitId}
      </Display>
      <fieldset className="cal-stack-6">
        <legend className="t-sm" style={{ fontWeight: 500 }}>
          Who moves
        </legend>
        {clash.bookings.map((b) => (
          <ChoiceCard
            key={b.reservationId}
            name="relocate-who"
            checked={b.reservationId === movingId}
            onChange={() => {
              setMovingId(b.reservationId)
              setUnitId(null)
            }}
            label={b.guestName}
            note={`${channelName(b.channel)}, ${range(b.arrival, b.departure)}, ${b.guests} guest${b.guests === 1 ? '' : 's'}${b.reservationId === clash.moves.reservationId ? ' · suggested: booked last' : ''}`}
          />
        ))}
      </fieldset>
      <fieldset className="cal-stack-6">
        <legend className="t-sm" style={{ fontWeight: 500 }}>
          Free flat{nights ? `, ${range(nights.from, nights.to)}` : ''}
        </legend>
        {replacements.length === 0 && <Text size="sm">No flat in the city is free for all those nights and fits everyone. Offer a hotel or a refund on Moves.</Text>}
        {replacements.map((r) => (
          <ChoiceCard
            key={r.flat.unitId}
            name="relocate-flat"
            checked={r.flat.unitId === chosen?.flat.unitId}
            onChange={() => setUnitId(r.flat.unitId)}
            label={r.flat.name}
            note={`${r.where} · ${r.flat.bedrooms === 0 ? 'studio' : `${r.flat.bedrooms} bedroom${r.flat.bedrooms === 1 ? '' : 's'}`} · up to ${r.flat.maxOccupancy}${r.downgrade ? ` · downgrade: ${r.downgrade}` : ''}`}
          />
        ))}
      </fieldset>
      {chosen && (
        <>
          <TextArea
            label={`The agent's message to ${firstName(moving.guestName)}`}
            hint="Sent first in their chat. Then they get the one option, with any downgrade, and answer yes or no within an hour."
            rows={6}
            maxLength={RELOCATION_MESSAGE_MAX}
            value={message}
            onChange={(e) => setEdited({ for: movingId, text: e.target.value })}
          />
          {error && (
            <Text role="alert" style={{ fontWeight: 600 }}>
              {error}
            </Text>
          )}
          <Button variant="brand" disabled={busy || message.trim() === ''} onClick={() => void hold()}>
            Hold {chosen.flat.name} and tell {firstName(moving.guestName)}
          </Button>
        </>
      )}
    </Card>
  )
}
