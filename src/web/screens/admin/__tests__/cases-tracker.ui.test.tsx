// The Cases tracker on its own (it takes the tracked cases as props and
// reaches no module): does each case show in its stage with the cases it
// shares a job with, and can a colleague switch to the list and search, by
// keyboard too.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { PlaceBook } from '../../../../domain/places'
import { ThemeProvider } from '../../../ui'
import { CasesTracker } from '../CasesTrackerScreen'
import type { Person } from '../data'
import { trackCases, type StayPlace } from '../logic/tracker'
import type { CaseActions } from '../logic/caseActions'
import { aCase, aJob, AYLIN, LENA, NOW, PM_BERLIN } from '../logic/__tests__/rows'

const ANNA = 'rsv-3eeb36b503f1'
const CAMILLE = 'rsv-02979f46a940'
const BACK = 'bld-650cdd7b0c00'
const stays = new Map<string, StayPlace>([
  [ANNA, { guestName: 'Anna Zielińska', bookingCode: '5147351108', unitId: 'unt-a80ad179fd0b', unitName: 'Lindenhof Loft 31', buildingPmsId: '7001.7101.7202' }],
  [CAMILLE, { guestName: 'Camille Moreau', bookingCode: 'HMW3M7A4R4', unitId: 'unt-f781c5368a2e', unitName: 'Lindenhof Garden Flat 02', buildingPmsId: '7001.7101.7202' }],
])
const buildings = [{ id: BACK, pmsId: '7001.7101.7202', name: 'Lindenhof', ref: 'BLD-9012' }]
const people = new Map<string, Person>([
  [PM_BERLIN, { id: PM_BERLIN, name: 'Property Management Berlin', type: 'Team', parentId: null }],
  [LENA, { id: LENA, name: 'Lena Hartmann', type: 'Employee', parentId: null }],
])
const at = '2026-11-28T10:00:00+01:00'
const jobs = [
  aJob({ id: 'J-1', held_by_id: LENA, status: 'in_progress' }),
  aJob({ id: 'J-2', scope: 'multi_unit', property_resource_id: BACK, title: 'Check the heating for the whole building', details: 'Two flats without heating since the morning.' }),
]
const places: PlaceBook = { properties: [], units: [], reservationUnits: new Map() }
const cases = trackCases({
  cases: [
    aCase({ id: 'C-2040', reservation_resource_id: ANNA, title: 'Heating', status: 'needs_you', needs_you_reason: 'guest_asked' }),
    aCase({ id: 'C-2041', reservation_resource_id: CAMILLE, title: 'Heating, building', taken_over_by_id: null }),
  ],
  jobs,
  caseJobs: [
    { case_id: 'C-2040', job_id: 'J-1', created_at: at },
    { case_id: 'C-2040', job_id: 'J-2', created_at: at },
    { case_id: 'C-2041', job_id: 'J-2', created_at: at },
  ],
  stays,
  buildings,
  now: NOW,
})

const renderTracker = () =>
  render(
    <ThemeProvider storage={null}>
      <MemoryRouter>
        <CasesTracker cases={cases} jobs={new Map(jobs.map((j) => [j.id, j]))} places={places} people={people} buildings={buildings} me={AYLIN} now={NOW} />
      </MemoryRouter>
    </ThemeProvider>,
  )

describe('the Cases tracker', () => {
  it('shows each case in its stage, with its jobs, and the cases sharing the building check under Lindenhof', () => {
    renderTracker()
    const needsYou = screen.getByRole('region', { name: 'Needs you' })
    const anna = within(needsYou).getByRole('article', { name: /C-2040/ })
    expect(within(anna).getByRole('list', { name: 'Jobs' })).toHaveTextContent('Property Management Berlin')
    expect(within(anna).getByRole('link', { name: 'Open C-2040: Heating' })).toHaveAttribute('href', '/admin/cases/C-2040')
    expect(within(needsYou).getByRole('group', { name: /^Lindenhof/ })).toContainElement(anna)

    const agent = screen.getByRole('region', { name: 'Agent handling' })
    expect(within(agent).getByRole('group', { name: /^Lindenhof · BLD-9012: 2 cases share J-2/ })).toHaveTextContent('Camille Moreau')
  })

  it('switching to the list by keyboard and searching a booking code leaves that guest', async () => {
    const user = userEvent.setup()
    renderTracker()
    const view = screen.getByRole('radiogroup', { name: 'View' })
    await user.click(within(view).getByRole('radio', { name: 'Board' }))
    await user.keyboard('{ArrowRight}')
    const list = screen.getByRole('list', { name: 'Cases' })
    expect(within(list).getAllByRole('link')).toHaveLength(2)

    await user.type(screen.getByRole('searchbox', { name: 'Guest or booking code' }), 'hmw3m')
    expect(within(screen.getByRole('list', { name: 'Cases' })).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['/admin/cases/C-2041'])
  })

  it('opening a ticket by keyboard shows the whole ticket and every case it serves, and Close hides it again', async () => {
    const user = userEvent.setup()
    renderTracker()
    const anna = screen.getByRole('article', { name: /C-2040/ })
    within(anna).getByRole('button', { name: /Open ticket J-2/ }).focus()
    await user.keyboard('{Enter}')

    const ticket = screen.getByRole('dialog', { name: 'Check the heating for the whole building' })
    expect(ticket).toHaveTextContent('Two flats without heating since the morning.')
    expect(ticket).toHaveTextContent('Property Management Berlin')
    expect(within(ticket).getByRole('link', { name: /C-2040/ })).toHaveAttribute('href', '/admin/cases/C-2040')
    expect(within(ticket).getByRole('link', { name: /C-2041/ })).toHaveAttribute('href', '/admin/cases/C-2041')

    await user.click(within(ticket).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('a case is resolved from the board by keyboard, with a reason; a column that follows the tickets is not offered', async () => {
    const user = userEvent.setup()
    const moved: unknown[] = []
    const agentHolds: CaseActions = { heldBy: 'agent', takeOver: true, handBack: false, reply: false, answerDraft: false, openJob: true, callGuest: true, resolve: true }
    render(
      <ThemeProvider storage={null}>
        <MemoryRouter>
          <CasesTracker
            cases={cases}
            jobs={new Map(jobs.map((j) => [j.id, j]))}
            places={places}
            people={people}
            buildings={buildings}
            me={AYLIN}
            now={NOW}
            actionsFor={() => agentHolds}
            onMove={async (...args) => {
              moved.push(args)
              return null
            }}
          />
        </MemoryRouter>
      </ThemeProvider>,
    )
    const camille = within(screen.getByRole('region', { name: 'Agent handling' })).getByRole('article', { name: /C-2041/ })
    const menu = within(camille).getByLabelText('Move C-2041 to')
    expect(within(menu).getAllByRole('option').map((o) => o.textContent)).toEqual(['Move to…', 'Needs you', 'Resolved today'])

    await user.selectOptions(menu, 'Resolved today')
    const dialog = screen.getByRole('dialog', { name: 'Resolve C-2041' })
    expect(within(dialog).getByRole('button', { name: 'Resolve case' })).toBeDisabled()
    await user.type(within(dialog).getByLabelText('Reason for closing'), 'Fixed on site{Enter}')

    expect(moved).toEqual([['C-2041', 'staff.resolved', 'Fixed on site']])
    expect(await screen.findByRole('status')).toHaveTextContent('C-2041 moved to Resolved today.')
  })
})
