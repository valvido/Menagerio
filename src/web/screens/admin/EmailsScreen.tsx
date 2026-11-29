import { useState } from 'react'
import { teamLabel } from '../../../domain/teams'
import { Display, Input, Mono, Panel, Pill, Text, TextLink, type PillTone } from '../../ui'
import { useLive } from '../../live'
import { useAdmin } from './data'
import { EmailLetter } from './EmailLetter'
import { emailList, emailStatusLabel, matchesEmail, type Email } from './logic/emails'
import { ago, dayAndTime } from './logic/time'

const TONE: Record<Email['status'], PillTone> = { sent: 'done', pending: 'progress', failed: 'urgent' }

/**
 * Emails: every email the agent sent to a partner, a technician or a
 * back-office team, newest first, live. Nothing leaves (a fake sender marks
 * them sent); the list shows who was told what, about which case and job.
 */
export function EmailsScreen() {
  const data = useAdmin()
  const notifications = useLive('notifications', { filter: { channel: 'email' }, order: { column: 'created_at', ascending: false } })
  const [search, setSearch] = useState('')
  // Teams by their label ("Property Management DE"), people by name.
  const nameOf = (id: string) => {
    const name = data.people.get(id)?.name
    return name && teamLabel(name)
  }
  const all = emailList(notifications.rows, nameOf)
  const shown = all.filter((e) => matchesEmail(e, search))

  return (
    <div className="adm-stack-12" style={{ gap: 24 }}>
      <header className="adm-head">
        <div className="adm-stack-8">
          <Mono size="sm" className="muted">
            The agent's emails to partners and teams · {all.length} {all.length === 1 ? 'email' : 'emails'} · demo, nothing leaves
          </Mono>
          <Display size={48} as="h1">
            Emails
          </Display>
        </div>
        <Input
          className="adm-emails-search"
          label="Search emails"
          hideLabel
          type="search"
          placeholder="Search name, subject, case, job"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </header>

      {notifications.error && (
        <Text role="alert" size="sm" className="ui-error">
          Could not load the emails: {notifications.error}
        </Text>
      )}

      {notifications.loading && all.length === 0 ? (
        <Text tone="muted" role="status">
          Loading emails…
        </Text>
      ) : shown.length === 0 ? (
        <Panel className="adm-empty">
          <Text tone="sec">{all.length === 0 ? 'No emails yet. When the agent writes to a partner or a team, the email shows up here.' : 'No email matches your search.'}</Text>
        </Panel>
      ) : (
        <Panel>
          <ul className="adm-plain" aria-label="Emails sent">
            {shown.map((email) => (
              <EmailItem key={email.id} email={email} now={data.now} />
            ))}
          </ul>
        </Panel>
      )}
    </div>
  )
}

function EmailItem({ email, now }: { email: Email; now: Date }) {
  return (
    <li className="adm-email">
      <details>
        <summary className="adm-email-row">
          <span className="adm-stack-2">
            <Text className="adm-email-to">{email.to}</Text>
            {email.address !== email.to && (
              <Text size="xs" tone="muted" className="adm-ellipsis">
                {email.address}
              </Text>
            )}
          </span>
          <Text size="sm" className="adm-email-subject">
            {email.subject}
          </Text>
          <span className="adm-stack-2 adm-email-when">
            <Pill tone={TONE[email.status]}>{emailStatusLabel(email.status)}</Pill>
            <time className="t-xs muted" dateTime={email.at} title={dayAndTime(new Date(email.at))}>
              {ago(email.at, now)}
            </time>
          </span>
        </summary>
        <div className="adm-email-open">
          {email.status === 'failed' && email.lastError && (
            <Text size="sm" className="ui-error">
              Not sent: {email.lastError}
            </Text>
          )}
          <EmailLetter to={email.to} address={email.address} subject={email.subject} body={email.body} />
        </div>
      </details>
      <span className="adm-email-refs">
        {email.caseId && (
          <TextLink to={`/admin/cases/${encodeURIComponent(email.caseId)}`} aria-label={`Open case ${email.caseId}`}>
            <Mono size="sm">{email.caseId}</Mono>
          </TextLink>
        )}
        {email.jobId && (
          <Mono size="sm" className="muted">
            {email.jobId}
          </Mono>
        )}
      </span>
    </li>
  )
}
