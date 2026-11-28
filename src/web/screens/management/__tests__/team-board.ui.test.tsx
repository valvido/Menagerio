// The team board on its own (it reads the management app's loaded data from
// context and sends changes through the changer it is handed): can a
// colleague open any job on it, a teammate's or one with a partner, by
// keyboard too.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useParams } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ThemeProvider } from '../../../ui'
import { ManagementContext, type ManagementData, type Person } from '../data'
import { aJob, at, JONAS, KOWALCZYK, SOPHIE, TEAM } from '../logic/__tests__/rows'
import { TeamBoardView } from '../TeamBoardView'

const people: Person[] = [
  { id: SOPHIE, name: 'Sophie Wendt', type: 'Employee', parentId: TEAM },
  { id: JONAS, name: 'Jonas Albrecht', type: 'Employee', parentId: TEAM },
  { id: KOWALCZYK, name: 'Haustechnik Kowalczyk', type: 'Technician', parentId: null },
]

const VISIT = aJob({ id: 'J-5140', title: 'Bring a second heater', held_by_id: JONAS, stage: 'en_route', status: 'in_progress' })
const REPAIR = aJob({ id: 'J-5141', kind: 'repair', title: 'Gas boiler F.28', held_by_id: JONAS, dispatched_to_id: KOWALCZYK, booked_for: at('16:00'), status: 'in_progress' })

function data(): ManagementData {
  return {
    me: { personId: SOPHIE, teamId: TEAM, name: 'Sophie Wendt', teamName: 'Property Management · Berlin' },
    jobs: [VISIT, REPAIR],
    members: [],
    casesOfJob: new Map(),
    cases: new Map(),
    people: new Map(people.map((p) => [p.id, p])),
    colleagues: people.filter((p) => p.type === 'Employee'),
    places: new Map(),
    now: new Date(at('15:00')),
    connection: 'live',
    loading: false,
    error: null,
    reload: () => {},
  }
}

function Tracker() {
  const { jobId } = useParams()
  return <h1>Tracker of {jobId}</h1>
}

const renderBoard = () =>
  render(
    <ThemeProvider storage={null}>
      <ManagementContext.Provider value={data()}>
        <MemoryRouter initialEntries={['/management/team']}>
          <Routes>
            <Route path="/management/team" element={<TeamBoardView changer={{ change: () => Promise.resolve(true), busy: false, error: null }} />} />
            <Route path="/management/jobs/:jobId" element={<Tracker />} />
          </Routes>
        </MemoryRouter>
      </ManagementContext.Provider>
    </ThemeProvider>,
  )

describe('the team board', () => {
  it('opens a job a teammate holds, by keyboard', async () => {
    const user = userEvent.setup()
    renderBoard()

    const jonas = screen.getByRole('region', { name: 'Jonas Albrecht' })
    const link = within(jonas).getByRole('link', { name: 'J-5140 Bring a second heater' })
    link.focus()
    await user.keyboard('{Enter}')

    expect(screen.getByRole('heading', { name: 'Tracker of J-5140' })).toBeVisible()
  })

  it('opens a job that is with a partner', async () => {
    const user = userEvent.setup()
    renderBoard()

    const partner = screen.getByRole('region', { name: 'Haustechnik Kowalczyk' })
    await user.click(within(partner).getByRole('link', { name: 'J-5141 Gas boiler F.28' }))

    expect(screen.getByRole('heading', { name: 'Tracker of J-5141' })).toBeVisible()
  })
})
