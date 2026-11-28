import { useState } from 'react'
import type { JobChange } from '../../../domain/events'
import { isClosed, type JobStage } from '../../../domain/jobs'
import { Button, ButtonLink, Card, JobStatusPill, SegmentedToggle, Text, TextArea } from '../../ui'
import type { Place } from './data'
import { OUTCOMES, reportEffect, type ChangeKind, type JobRow, type Outcome, type ReportEffect } from './logic/jobs'
import { clockTime, dayTime } from './logic/time'

export type JobReportViewProps = {
  job: JobRow
  place: Place
  allowed: ReadonlySet<ChangeKind>
  dispatchedName: string | null
  times: Partial<Record<JobStage, string>>
  busy: boolean
  error: string | null
  /** Answers true when casework made the change. */
  onChange: (change: JobChange) => Promise<boolean>
}

const EFFECT: Record<ReportEffect, string> = {
  closes: 'Closes the job. Guest Communication tells the guest; the case stays open until the guest confirms.',
  waits_for_owner: 'The job waits for the owner’s consent in writing. Your team records it on the Decisions desk.',
  stays_open: 'The job stays open with your report, so the team can follow up.',
}

/** The job report (PMApp-Report) on its own: takes props, reaches no module. */
export function JobReportView({ job, place, allowed, dispatchedName, times, busy, error, onChange }: JobReportViewProps) {
  const [outcome, setOutcome] = useState<Outcome | ''>('')
  const [notes, setNotes] = useState('')
  // Once the report went through, the form goes: sending it again would be a second report.
  const [reported, setReported] = useState(false)
  const onSite = times.on_site
  const minutes = onSite && times.done ? Math.round((Date.parse(times.done) - Date.parse(onSite)) / 60_000) : null
  const canReport = allowed.has('report') && !isClosed(job.status) && !reported

  return (
    <div className="mg-page">
      <div className="mg-stack-4">
        <div className="mg-row-8 mg-wrap">
          <JobStatusPill status={job.status} waitingFor={job.waiting_for} />
          {job.status === 'done' && times.done && <Text size="sm">Done · {clockTime(times.done)}</Text>}
        </div>
        <h1 className="disp d-32" style={{ margin: 0 }}>
          {job.title}
        </h1>
        <Text tone="sec">
          {place.label}
          {minutes !== null && ` · on site ${minutes} min`}
        </Text>
      </div>

      {error && (
        <Text role="alert" style={{ fontWeight: 600 }}>
          {error}
        </Text>
      )}

      {job.outcome && (
        <Card className="mg-card" aria-label="Report sent">
          <Text className="mg-strong">Report sent: {OUTCOMES.find((o) => o.value === job.outcome)?.label}</Text>
          {job.report && <Text size="sm">{job.report}</Text>}
          {job.reported_at && (
            <Text size="xs" tone="muted">
              {dayTime(job.reported_at)}
            </Text>
          )}
        </Card>
      )}

      {canReport && (
        <form
          className="mg-stack-16"
          aria-label="Job report"
          onSubmit={(e) => {
            e.preventDefault()
            if (!outcome || busy) return
            void onChange({ kind: 'report', outcome, ...(notes.trim() ? { report: notes.trim() } : {}) }).then((ok) => ok && setReported(true))
          }}
        >
          <div className="mg-stack-8">
            <Text className="mg-strong" aria-hidden="true">
              Outcome
            </Text>
            <SegmentedToggle<Outcome> label="Outcome" size="sm" value={outcome as Outcome} onChange={setOutcome} options={OUTCOMES} />
            {outcome && (
              <Text size="sm" tone="sec" role="status">
                {EFFECT[reportEffect(outcome, job)]}
              </Text>
            )}
          </div>
          <TextArea label="What you did" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={4000} />
          <Button type="submit" variant="primary" size="lg" block disabled={busy || !outcome}>
            Send report
          </Button>
        </form>
      )}

      {job.dispatched_to_id && (
        <Card className="mg-card" aria-label="Check the repair">
          <Text className="mg-strong">
            {dispatchedName ?? 'The partner'}
            {job.booked_for && ` · booked for ${dayTime(job.booked_for)}`}
          </Text>
          {job.checked_at ? (
            <Text size="sm">Checked {dayTime(job.checked_at)}. The job is done.</Text>
          ) : (
            <>
              <Text size="sm" tone="sec">
                The job is done once Property Management has checked the work.
              </Text>
              {allowed.has('check') && (
                <Button variant="primary" block disabled={busy} onClick={() => void onChange({ kind: 'check' })}>
                  Checked: the work is done
                </Button>
              )}
            </>
          )}
        </Card>
      )}

      <ButtonLink to="/management" variant="ghost" block>
        Back to my jobs
      </ButtonLink>
    </div>
  )
}
