// One email as a letter: who it went to, the subject, the body. Shown when a
// colleague opens an email, in Emails and on a case's timeline.
import { Text } from '../../ui'

export function EmailLetter({ to, address, subject, body }: { to: string; address: string; subject: string; body: string }) {
  return (
    <div className="adm-letter">
      <dl className="adm-letter-head">
        <dt className="mono-sm muted">To</dt>
        <dd className="t-sm">
          {to}
          {address && address !== to ? <span className="muted"> · {address}</span> : null}
        </dd>
        <dt className="mono-sm muted">Subject</dt>
        <dd className="t-sm">{subject || '(no subject)'}</dd>
      </dl>
      <Text size="sm" as="p" className="adm-pre adm-letter-body">
        {body}
      </Text>
    </div>
  )
}
