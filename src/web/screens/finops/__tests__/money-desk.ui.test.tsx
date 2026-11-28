// The FinOps desk on its own (it takes its rows and a way to mark one done,
// and reaches no module): Nadia closes a refund with one click, by keyboard
// too, sees why when it was closed already, and opens a deposit claim.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { ThemeProvider } from '../../../ui'
import { MoneyDeskView, type DeskItem, type MoneyDeskProps } from '../MoneyDeskView'

const row = (over: Partial<DeskItem>): DeskItem => ({
  id: 'M-1001',
  kind: 'refund',
  status: 'open',
  amount_eur: 236,
  reason: '2 nights, heating off',
  details: null,
  photo_paths: [],
  company: null,
  case_id: 'C-2040',
  due_on: null,
  created_at: '2026-11-29T12:00:00Z',
  done_at: null,
  guest: 'Anna Schmidt',
  flat: 'Lindenhof Loft 31',
  channel: 'bookingcom',
  ...over,
})

const ITEMS = [
  row({}),
  row({ id: 'M-1002', guest: 'Owen Garrity', amount_eur: 118, reason: '1 night' }),
  row({ id: 'M-1003', kind: 'deposit_claim', guest: 'Rhys Pendlebury', flat: 'Hofgarten Penthouse', amount_eur: 180, reason: '2 broken glasses, wine stain on the sofa', details: 'Cigarette ends on the terrace', photo_paths: ['a.jpg', 'b.jpg'] }),
]

/** The desk with a stand-in for the server: done means done, unless `refuse` names the item. */
function Desk({ kind, refuse }: { kind: MoneyDeskProps['kind']; refuse?: string }) {
  const [items, setItems] = useState(ITEMS)
  const onDone: MoneyDeskProps['onDone'] = async (id) => {
    if (id === refuse) return { ok: false, reason: 'This one was already closed.' }
    setItems((all) => all.map((i) => (i.id === id ? { ...i, status: 'done', done_at: '2026-11-30T09:00:00Z' } : i)))
    return { ok: true }
  }
  return (
    <ThemeProvider storage={null}>
      <MoneyDeskView kind={kind} items={items} today="2026-11-30" onDone={onDone} />
    </ThemeProvider>
  )
}

describe('the FinOps desk', () => {
  it('Nadia marks Anna\'s refund paid by keyboard, and it moves to done', async () => {
    const user = userEvent.setup()
    render(<Desk kind="refund" />)
    expect(screen.getByRole('heading', { name: 'Refunds to pay' })).toBeTruthy()
    const pay = screen.getByRole('button', { name: 'Mark paid: Anna Schmidt, 236 €' })
    pay.focus()
    await user.keyboard('{Enter}')
    const anna = screen.getByRole('rowheader', { name: 'Anna Schmidt' }).closest('tr')!
    expect(within(anna).getByText('Done')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Anna Schmidt/ })).toBeNull()
    expect(screen.getByText('2 money things to close')).toBeTruthy()
  })

  it('a refund closed elsewhere says so and stays open here', async () => {
    const user = userEvent.setup()
    render(<Desk kind="refund" refuse="M-1002" />)
    await user.click(screen.getByRole('button', { name: 'Mark paid: Owen Garrity, 118 €' }))
    expect(screen.getByRole('alert').textContent).toBe('This one was already closed.')
    expect(screen.getByRole('button', { name: 'Mark paid: Owen Garrity, 118 €' })).toBeTruthy()
  })

  it('a deposit claim opens with the damage and the photos', async () => {
    const user = userEvent.setup()
    render(<Desk kind="deposit_claim" />)
    await user.click(screen.getByRole('button', { name: 'Rhys Pendlebury' }))
    const claim = screen.getByRole('complementary', { name: 'Deposit claim, Hofgarten Penthouse' })
    expect(within(claim).getByText('Cigarette ends on the terrace')).toBeTruthy()
    expect(within(claim).getByText(/2 photos from the cleaning report/)).toBeTruthy()
  })
})
