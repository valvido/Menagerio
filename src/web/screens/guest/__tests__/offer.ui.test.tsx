// The guest's one offer on their request (S01: a hotel for tonight, a move,
// a refund), with a stand-in casework: an answer it accepts changes the
// offer the way Realtime brings it; one it refuses comes back with the reason.
// Can the guest read the option and any downgrade, and say yes or no, by
// keyboard and screen reader too.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ThemeProvider } from '../../../ui'
import { RequestScreen } from '../RequestScreen'
import type { OfferRow, RequestRow } from '../requests'

const REQUEST = { id: 'C-2040', guest_title: 'Heating', status: 'in_progress', created_at: '2026-11-28T10:20:00+01:00', guest_confirmed_at: null, resolved_at: null } as unknown as RequestRow

const offer = (over: Partial<OfferRow> = {}): OfferRow => ({
  id: '7b0c8a2e-0000-4000-8000-000000000001',
  case_id: 'C-2040',
  job_id: 'J-5121',
  option_id: 'move',
  kind: 'move',
  unit_resource_id: 'unt-04d1cfc2733a',
  nights_from: '2026-11-29',
  nights_to: '2026-12-01',
  amount_eur: null,
  title: 'Move to Lindenhof Studio 11',
  details: 'Another Arbio apartment at the same address, a studio, for 2 nights.',
  downgrade: 'It is a studio, so it is smaller than your apartment.',
  status: 'open',
  answer_by: '2026-11-28T18:20:00+01:00',
  answered_at: null,
  created_at: '2026-11-28T17:20:00+01:00',
  ...over,
})

/** The request screen with casework's stand-in behind the answer. */
function setup(refuse?: string) {
  const answers: { caseId: string; offerId: string; yes: boolean }[] = []
  function Host() {
    const [offers, setOffers] = useState([offer()])
    const answer = async (caseId: string, offerId: string, yes: boolean) => {
      answers.push({ caseId, offerId, yes })
      if (refuse) return refuse
      setOffers((rows) => rows.map((o) => (o.id === offerId ? { ...o, status: yes ? 'accepted' : 'declined' } : o)))
      return null
    }
    return (
      <ThemeProvider>
        <MemoryRouter initialEntries={['/stay/requests/C-2040']}>
          <Routes>
            <Route
              path="/stay/requests/:caseId"
              element={<RequestScreen top={null} requests={[REQUEST]} events={[]} loading={false} failed={false} retry={() => {}} offers={offers} answer={answer} />}
            />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    )
  }
  render(<Host />)
  return { answers }
}

describe('the guest’s offer', () => {
  it('shows the one option with the downgrade said plainly, and a yes by keyboard reaches casework and closes the offer', async () => {
    const user = userEvent.setup()
    const { answers } = setup()
    const card = screen.getByRole('region', { name: 'Move to Lindenhof Studio 11' })
    expect(card).toHaveTextContent('Please note: It is a studio')
    expect(card).toHaveTextContent('If we do not hear from you, nothing changes.')

    screen.getByRole('button', { name: 'Yes, I accept' }).focus()
    await user.keyboard('{Enter}')

    expect(answers).toEqual([{ caseId: 'C-2040', offerId: offer().id, yes: true }])
    expect(screen.queryByRole('region', { name: 'Move to Lindenhof Studio 11' })).toBeNull()
  })

  it('an answer casework refuses (the time ran out) keeps the offer and says why', async () => {
    const user = userEvent.setup()
    setup('the offer ran out; a colleague will contact you')
    await user.click(screen.getByRole('button', { name: 'No, thank you' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('the offer ran out')
    expect(screen.getByRole('region', { name: 'Move to Lindenhof Studio 11' })).toBeInTheDocument()
  })
})
