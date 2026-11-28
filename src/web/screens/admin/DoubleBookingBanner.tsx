import { Attn, ButtonLink, Tag, Text } from '../../ui'
import { shortDay, type DoubleBookingAlert } from './logic/doubleBookings'

/** Proactive warning when two paid stays overlap this week (S08 · HOW_WE_WORK §10 step 1). */
export function DoubleBookingBanner({ alerts }: { alerts: DoubleBookingAlert[] }) {
  if (alerts.length === 0) return null
  return (
    <section aria-label="Double booking alerts" className="adm-stack-8">
      {alerts.map((a) => (
        <Attn key={a.id} as="article" aria-label={`Double booking in ${a.unitName}`}>
          <div className="adm-between adm-wrap">
            <div className="adm-stack-4">
              <div className="adm-row-8 adm-wrap">
                <Tag>Double booking</Tag>
                <Text style={{ fontWeight: 600 }}>
                  {a.unitName} · {shortDay(a.nightsFrom)} to {shortDay(a.nightsTo)}
                </Text>
              </div>
              <Text size="sm" tone="sec">
                {a.bookings.map((b) => `${b.guestName} (${b.channelLabel}, ${shortDay(b.arrival)}–${shortDay(b.departure)})`).join(' and ')} both paid.{' '}
                {a.movesGuestName} moves. Automatic check-in guide goes out {shortDay(a.guideDay)} — Central Ops must hold a replacement first.
              </Text>
            </div>
            <ButtonLink to={`/admin/playbook?view=brain&place=${a.unitId}`} size="sm" variant="brand">
              Inspect in Brain
            </ButtonLink>
          </div>
        </Attn>
      ))}
    </section>
  )
}
