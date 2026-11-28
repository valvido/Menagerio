import { useState, type ReactNode } from 'react'
import { Avatar, Button, Card, Display, Mono, Text } from '../../ui'
import { nameOf, useManagement } from './data'
import { JobCard } from './JobCard'
import { FieldLayout, Quiet } from './layouts'
import { allowedFor, nextLabel, STAGE_LABEL, teamBoard, type JobRow } from './logic/jobs'
import { clockTime } from './logic/time'
import { ShareJob } from './ShareJob'
import { useJobChange } from './useJobChange'

/** Team board (PMApp-Team): what nobody has taken yet, who has what, what is with partners. */
export function TeamBoardScreen() {
  const data = useManagement()
  const changer = useJobChange()
  const [sharing, setSharing] = useState<string | null>(null)
  const board = teamBoard(data.jobs, { teamId: data.me.teamId, me: data.me.personId, colleagues: data.colleagues })
  const others = data.colleagues.filter((c) => c.id !== data.me.personId)

  return (
    <FieldLayout>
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
                      <Button size="sm" variant="primary" disabled={changer.busy} onClick={() => void changer.change(job.id, { kind: 'take' })} label={`Take ${job.id}`}>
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
                        onChange={(change) =>
                          void changer.change(job.id, change).then((ok) => {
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
                    <Mono size="sm">{job.id}</Mono> {job.title}
                    {job.booked_for && <Text tone="muted"> · booked {clockTime(job.booked_for)}</Text>}
                  </Text>
                ))}
              </Card>
            ))}
          </section>
        )}
      </div>
    </FieldLayout>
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
            <Mono size="sm" className="muted">
              {job.id}
            </Mono>{' '}
            {job.title}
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
