import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ThemeProvider } from '../../../ui'
import { DoubleBookingBanner } from '../DoubleBookingBanner'
import type { DoubleBookingAlert } from '../logic/doubleBookings'

const S08: DoubleBookingAlert = {
  id: 'unt-work:rsv-mei:rsv-robert',
  unitId: 'unt-work',
  unitName: 'Kanalblick Work and Stay',
  nightsFrom: '2026-12-04',
  nightsTo: '2026-12-06',
  guideDay: '2026-12-01',
  bookings: [
    { reservationId: 'rsv-mei', guestName: 'Mei Tanaka', channelLabel: 'Airbnb', arrival: '2026-12-04', departure: '2026-12-07' },
    { reservationId: 'rsv-robert', guestName: 'Robert Kline', channelLabel: 'Expedia', arrival: '2026-12-03', departure: '2026-12-06' },
  ],
  movesGuestName: 'Robert Kline',
}

const renderBanner = (alerts: DoubleBookingAlert[]) =>
  render(
    <ThemeProvider storage={null}>
      <MemoryRouter>
        <DoubleBookingBanner alerts={alerts} />
      </MemoryRouter>
    </ThemeProvider>,
  )

describe('the Overview double-booking banner', () => {
  it('renders nothing when there are no double bookings', () => {
    renderBanner([])
    expect(screen.queryByRole('region', { name: 'Double booking alerts' })).not.toBeInTheDocument()
  })

  it('warns about Kanalblick 1.2 with guests, check-in guide date, and deep link into the Brain', () => {
    renderBanner([S08])
    const card = screen.getByRole('article', { name: 'Double booking in Kanalblick Work and Stay' })
    expect(card).toHaveTextContent('Mei Tanaka (Airbnb')
    expect(card).toHaveTextContent('Robert Kline (Expedia')
    expect(card).toHaveTextContent('Robert Kline moves')
    expect(card).toHaveTextContent('1 Dec')
    expect(within(card).getByRole('link', { name: 'Inspect in Brain' })).toHaveAttribute('href', '/admin/playbook?view=brain&place=unt-work')
  })
})
