// The job tracker and the job report on their own (they take props and reach
// no module). Each change goes through the real job rules (applyChange), the
// way casework would answer it: can the colleague who holds a job walk the
// visit, by keyboard too, see why a change was refused, and send the report.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { CaseOutcome, JobChange, Refusal } from '../../../../domain/events'
import { applyChange, type JobPatch } from '../../../../domain/jobs'
import { ThemeProvider } from '../../../ui'
import { JobReportView } from '../JobReportView'
import { JobTrackerView } from '../JobTrackerView'
import { actorOf, allowedFor, jobState, type JobRow, type Me } from '../logic/jobs'
import { failureOf } from '../logic/labels'
import { aJob, at, JONAS, KOWALCZYK, SOPHIE, TEAM } from '../logic/__tests__/rows'

const ME: Me = { personId: SOPHIE, teamId: TEAM }
const NOW = '2026-11-28T19:00:00+01:00'

const COLUMN: Partial<Record<keyof JobPatch, keyof JobRow>> = {
  heldById: 'held_by_id',
  stage: 'stage',
  status: 'status',
  waitingFor: 'waiting_for',
  outcome: 'outcome',
  report: 'report',
  reportedAt: 'reported_at',
  ownerConsent: 'owner_consent',
  ownerConsentAt: 'owner_consent_at',
}

const refusedWith = (refused: Refusal): CaseOutcome => ({
  eventId: 'e',
  repeated: false,
  replies: [],
  drafts: [],
  changed: { cases: [], jobs: [] },
  handedToPerson: [],
  refused,
})

/** Casework's answer to a change: the job rules decide, the patch lands on the row. */
function handle(job: JobRow, change: JobChange, shown: JobRow): { job: JobRow; error: string | null } {
  const result = applyChange(jobState(job), change, actorOf(ME), NOW)
  if (!result.ok) return { job: shown, error: failureOf({ outcome: refusedWith(result.refusal) }) }
  const row = { ...job } as Record<string, unknown>
  for (const [key, value] of Object.entries(result.patch)) {
    const column = COLUMN[key as keyof JobPatch]
    if (column) row[column] = value
  }
  return { job: row as JobRow, error: null }
}

type HarnessProps = { initial: JobRow; view: 'tracker' | 'report'; sent: JobChange[]; meanwhile?: Partial<JobRow> }

/** The view with the state casework answers with, recording what the colleague sends. `meanwhile`: what changed on the server unseen. */
function Harness({ initial, view, sent, meanwhile }: HarnessProps) {
  const [state, setState] = useState<{ job: JobRow; error: string | null }>({ job: initial, error: null })
  const onChange = (change: JobChange) => {
    sent.push(change)
    const next = handle({ ...state.job, ...meanwhile }, change, state.job)
    setState(next)
    return Promise.resolve(next.error === null)
  }
  const common = { job: state.job, place: { label: 'Lindenhof Studio 11', detail: null }, allowed: allowedFor(state.job, ME), busy: false, error: state.error, onChange, times: {} }
  if (view === 'report') return <JobReportView {...common} dispatchedName={null} />
  return (
    <JobTrackerView
      {...common}
      teamName="Property Management · Berlin"
      holderName={state.job.held_by_id === SOPHIE ? 'Sophie Wendt (you)' : state.job.held_by_id ? 'Jonas Albrecht' : null}
      memberNames={[]}
      dispatchedName={null}
      cases={[]}
      colleagues={[{ id: JONAS, name: 'Jonas Albrecht' }]}
      memberIds={[]}
      overdue={false}
      now={new Date(NOW)}
    />
  )
}

const renderJob = (initial: JobRow, view: 'tracker' | 'report' = 'tracker', sent: JobChange[] = [], meanwhile?: Partial<JobRow>) =>
  render(
    <ThemeProvider storage={null}>
      <MemoryRouter>
        <Harness initial={initial} view={view} sent={sent} meanwhile={meanwhile} />
      </MemoryRouter>
    </ThemeProvider>,
  )

describe('the job tracker', () => {
  it('walks the holder through the visit one tap at a time, up to I’m here', async () => {
    const user = userEvent.setup()
    const sent: JobChange[] = []
    renderJob(aJob({ held_by_id: SOPHIE }), 'tracker', sent)

    await user.click(screen.getByRole('button', { name: 'Accept job' }))
    await user.click(screen.getByRole('button', { name: 'I’m on the way' }))
    await user.click(screen.getByRole('button', { name: 'I’m here' }))

    expect(sent).toEqual([
      { kind: 'stage', stage: 'accepted' },
      { kind: 'stage', stage: 'en_route' },
      { kind: 'stage', stage: 'on_site' },
    ])
    expect(screen.getByRole('button', { name: 'Start work' })).toBeVisible()
    expect(screen.getByText('Working on it').closest('li')).toHaveAttribute('aria-current', 'step')
    expect(screen.getByRole('link', { name: 'Write job report' })).toBeVisible()
  })

  it('lets a colleague take a job nobody holds, by keyboard', async () => {
    const user = userEvent.setup()
    const sent: JobChange[] = []
    renderJob(aJob(), 'tracker', sent)

    const take = screen.getByRole('button', { name: 'Take this job' })
    take.focus()
    await user.keyboard('{Enter}')

    expect(sent).toEqual([{ kind: 'take' }])
    expect(screen.getByText('Sophie Wendt (you)')).toBeVisible()
    expect(screen.getByRole('button', { name: 'I’m on the way' })).toBeVisible()
  })

  it('hands the job to a colleague, who holds it from then on', async () => {
    const user = userEvent.setup()
    const sent: JobChange[] = []
    renderJob(aJob({ held_by_id: SOPHIE, stage: 'accepted', status: 'in_progress' }), 'tracker', sent)

    await user.click(screen.getByRole('radio', { name: 'Hand over' }))
    await user.selectOptions(screen.getByLabelText('Colleague'), 'Jonas Albrecht')
    await user.click(screen.getByRole('button', { name: 'Hand over' }))

    expect(sent).toEqual([{ kind: 'handOver', toPersonId: JONAS }])
    expect(screen.getByText('Jonas Albrecht')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'I’m on the way' })).toBeNull()
  })

  it('says why, when the job was handed to someone else meanwhile', async () => {
    const user = userEvent.setup()
    // Jonas holds the job by now; Sophie's screen still shows it as hers.
    renderJob(aJob({ held_by_id: SOPHIE, stage: 'accepted', status: 'in_progress' }), 'tracker', [], { held_by_id: JONAS })

    await user.click(screen.getByRole('button', { name: 'I’m on the way' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Only the colleague who holds the job can do this.')
  })
})

describe('the job tracker of a teammate’s job', () => {
  it('lets Sophie check a repair Jonas holds once the technician reported, and nothing else', async () => {
    const user = userEvent.setup()
    const sent: JobChange[] = []
    const repair = aJob({ kind: 'repair', held_by_id: JONAS, stage: 'accepted', status: 'in_progress', dispatched_to_id: KOWALCZYK, reported_at: at('18:00') })
    renderJob(repair, 'tracker', sent)

    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Checked: the work is done'])
    expect(screen.queryByRole('link', { name: 'Write job report' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Progress' })).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Checked: the work is done' }))
    expect(sent).toEqual([{ kind: 'check' }])
  })

  it('shows Sophie a visit Jonas holds without a button to change it', () => {
    renderJob(aJob({ held_by_id: JONAS, stage: 'en_route', status: 'in_progress' }))

    expect(screen.getByText('Jonas Albrecht')).toBeVisible()
    expect(screen.queryAllByRole('button')).toEqual([])
    expect(screen.queryByRole('link', { name: 'Write job report' })).toBeNull()
  })
})

describe('the job report', () => {
  it('sends the outcome and what was done, chosen by keyboard', async () => {
    const user = userEvent.setup()
    const sent: JobChange[] = []
    renderJob(aJob({ held_by_id: SOPHIE, stage: 'on_site', status: 'in_progress' }), 'report', sent)

    expect(screen.getByRole('button', { name: 'Send report' })).toBeDisabled()
    screen.getByRole('radio', { name: 'Fixed on site' }).focus()
    await user.keyboard(' ')
    await user.type(screen.getByLabelText('What you did'), 'Changed both batteries, lock reachable again.')
    await user.click(screen.getByRole('button', { name: 'Send report' }))

    expect(sent).toEqual([{ kind: 'report', outcome: 'fixed_on_site', report: 'Changed both batteries, lock reachable again.' }])
    expect(screen.getByLabelText('Report sent')).toHaveTextContent('Fixed on site')
    expect(screen.queryByRole('button', { name: 'Send report' })).toBeNull()
  })

  it('a report that leaves the job open cannot be sent twice', async () => {
    const user = userEvent.setup()
    const sent: JobChange[] = []
    renderJob(aJob({ held_by_id: SOPHIE, stage: 'on_site', status: 'in_progress' }), 'report', sent)

    await user.click(screen.getByRole('radio', { name: 'Needs technician' }))
    await user.click(screen.getByRole('button', { name: 'Send report' }))

    expect(sent).toEqual([{ kind: 'report', outcome: 'needs_technician' }])
    expect(screen.getByLabelText('Report sent')).toHaveTextContent('Needs technician')
    expect(screen.queryByRole('button', { name: 'Send report' })).toBeNull()
  })
})
