import { useState, type ReactNode } from 'react'
import type { JobChange } from '../../../domain/events'
import { Avatar, Button, Card, Display, Mono, Text, TextLink } from '../../ui'
import { nameOf, useManagement } from './data'
import { JobCard } from './JobCard'
import { Quiet } from './layouts'
import { allowedFor, nextLabel, STAGE_LABEL, teamBoard, type JobRow } from './logic/jobs'
import { clockTime } from './logic/time'
import { ShareJob } from './ShareJob'
import type { JobChanger } from './useJobChange'

export type TeamBoardViewProps = {
  /** Sends one change to a job, as useJobChange does. */
  changer: JobChanger
}

/**
 * The team board (PMApp-Team) on its own: it reads what the management app
 * loaded and sends changes through `changer`. Every job on it opens its
 * tracker, where the buttons follow what the viewer may do.
 */
export function TeamBoardView({ changer }: TeamBoardViewProps) {
  const data = useManagement()
  const [sharing, setSharing] = useState<string | null>(null)
  const board = teamBoard(data.jobs, {
    teamId: data.me.teamId,
    me: data.me.personId,
    colleagues: data.colleagues,
  })
  const others = data.colleagues.filter((c) => c.id !== data.me.personId)

  const change = (jobId: string, c: JobChange) => changer.change(jobId, c)

  return (
    <div className="mg-page">
      <div className="mg-stack-4">
        <Mono size="sm" className="muted">
          {data.me.teamName}
        </Mono>
        <Display size={32} as="h1">
          Team board
        </Display>
      </div>
      {changer.error && (
        <Text role="alert" style={{ fontWeight: 600 }}>
          {changer.error}
        </Text>
      )}

      <section className="mg-stack-8" aria-labelledby="not-taken">
        <div className="mg-stack-4">
          <Display size={20} as="h2" id="not-taken">
            Not taken yet
          </Display>
          <Text size="xs" tone="muted">
            Anyone in the team can take these
          </Text>
        </div>
        {data.loading && board.notTaken.length === 0 ? (
          <Quiet>Loading…</Quiet>
        ) : board.notTaken.length === 0 ? (
          !data.error && <Quiet>Every job is taken.</Quiet>
        ) : (
          <ul className="mg-list">
            {board.notTaken.map((job) => (
              <li key={job.id}>
                <JobCard job={job}>
                  {allowedFor(job, data.me).has('take') && (
                    <Button size="sm" variant="primary" disabled={changer.busy} onClick={() => void change(job.id, { kind: 'take' })} label={`Take ${job.id}`}>
                      Take
                    </Button>
                  )}
                </JobCard>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mg-stack-8" aria-labelledby="who-has-what">
        <Display size={20} as="h2" id="who-has-what">
          Who has what
        </Display>
        {board.holders.map((holder) => {
          const name = nameOf(data.people, holder.personId) ?? holder.personId
          const isMe = holder.personId === data.me.personId
          return (
            <Card as="section" key={holder.personId} aria-label={name} className="mg-card">
              <div className="mg-between">
                <span className="mg-row-8">
                  <Avatar name={name} size="sm" />
                  <Text className="mg-strong">
                    {name}
                    {isMe && ' (you)'}
                  </Text>
                </span>
                <Text size="sm" tone="muted">
                  {holder.jobs.length === 1 ? '1 job' : `${holder.jobs.length} jobs`}
                </Text>
              </div>
              {holder.jobs.map((job) => (
                <HeldJob
                  key={job.id}
                  job={job}
                  mine={isMe}
                  sharing={sharing === job.id}
                  onShare={() => setSharing(sharing === job.id ? null : job.id)}
                  shareJob={
                    <ShareJob
                      job={job}
                      allowed={allowedFor(job, data.me)}
                      colleagues={others}
                      memberIds={data.members.filter((m) => m.job_id === job.id).map((m) => m.person_id)}
                      busy={changer.busy}
                      onChange={(c) =>
                        void change(job.id, c).then((ok) => {
                          if (ok) setSharing(null)
                        })
                      }
                    />
                  }
                />
              ))}
            </Card>
          )
        })}
      </section>

      {board.partners.length > 0 && (
        <section className="mg-stack-8" aria-labelledby="with-partners">
          <div className="mg-stack-4">
            <Display size={20} as="h2" id="with-partners">
              With partners
            </Display>
            <Text size="xs" tone="muted">
              You follow up
            </Text>
          </div>
          {board.partners.map((p) => (
            <Card as="section" key={p.partnerId} aria-label={nameOf(data.people, p.partnerId) ?? p.partnerId} className="mg-card">
              <Text className="mg-strong">{nameOf(data.people, p.partnerId)}</Text>
              {p.jobs.map((job) => (
                <Text size="sm" key={job.id}>
                  <JobLink job={job} />
                  {job.booked_for && <Text tone="muted"> · booked {clockTime(job.booked_for)}</Text>}
                </Text>
              ))}
            </Card>
          ))}
        </section>
      )}
    </div>
  )
}

function HeldJob(props: { job: JobRow; mine: boolean; sharing: boolean; onShare: () => void; shareJob: ReactNode }) {
  const data = useManagement()
  const { job } = props
  const allowed = allowedFor(job, data.me)
  const canShare = allowed.has('handOver') || allowed.has('askToJoin')
  return (
    <div className="mg-stack-8" style={{ borderTop: '1px solid var(--divider)', paddingTop: 8 }}>
      <div className="mg-between">
        <span className="mg-stack-4">
          <Text size="sm">
            <JobLink job={job} />
          </Text>
          <Text size="xs" tone="muted">
            {job.stage ? STAGE_LABEL[job.stage] : 'Not started'} · next: {nextLabel(job, allowed)}
          </Text>
        </span>
        {props.mine && canShare && (
          <Button size="sm" variant="ghost" aria-expanded={props.sharing} onClick={props.onShare} label={`Share ${job.id}`}>
            Share
          </Button>
        )}
      </div>
      {props.sharing && props.shareJob}
    </div>
  )
}

/** A job's id and title, opening its tracker. */
function JobLink({ job }: { job: JobRow }) {
  return (
    <TextLink to={`/management/jobs/${job.id}`}>
      <Mono size="sm">{job.id}</Mono> {job.title}
    </TextLink>
  )
}
