import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { composeEmail, emailFactsSchema, FACT_LABEL, type EmailFacts } from '../../../domain/building'
import { ButtonLink, Button, Card, Icon, Input, Mono, Pill, Text, TextArea } from '../../ui'
import { emailById, emailsOfJob, sendEmail, type BuildingEmailRow, type Sent } from '../building/api'
import { answerLine } from '../building/logic'
import '../building/building.css'
import { useManagement } from './data'
import { FieldLayout, Quiet } from './layouts'
import { dayTime } from './logic/time'

const STATUS_LOOK = { draft: { tone: 'needs', label: 'Draft' }, sent: { tone: 'wait', label: 'Sent · waiting for the answer' }, answered: { tone: 'done', label: 'Answered' } } as const

/** The facts Property Management edits, in the email's order; place and flats come first. */
const EDITABLE: (keyof EmailFacts)[] = ['place', 'problem', 'since', 'flats', 'found', 'guests', 'call']

/** On a job's tracker: the building's emergency email, if the agent drafted one. */
export function BuildingEmailCard({ jobId }: { jobId: string }) {
  const [emails, setEmails] = useState<BuildingEmailRow[]>([])
  useEffect(() => {
    let live = true
    emailsOfJob(jobId)
      .then((rows) => live && setEmails(rows))
      .catch(() => live && setEmails([]))
    return () => {
      live = false
    }
  }, [jobId])
  if (!emails.length) return null
  return (
    <section aria-label="Building management" className="mg-stack-8" style={{ padding: '0 16px 16px' }}>
      {emails.map((email) => (
        <Card key={email.id} className="mg-card">
          <div className="mg-between">
            <Text className="mg-strong">Emergency email to {email.to_name}</Text>
            <Pill tone={STATUS_LOOK[email.status].tone}>{STATUS_LOOK[email.status].label}</Pill>
          </div>
          <Text size="sm" tone="sec">
            {email.status === 'draft' ? 'The agent drafted it in German. Read it, add what you found, and send it.' : (email.subject ?? '')}
          </Text>
          <ButtonLink to={`/management/building-email/${email.id}`} size="sm" variant={email.status === 'draft' ? 'primary' : 'secondary'}>
            {email.status === 'draft' ? 'Review and send' : 'Open the email'}
          </ButtonLink>
        </Card>
      ))}
    </section>
  )
}

/** The emergency email to the building management (BM-Email): edit the German facts, send, and read the answer. */
export function BuildingEmailScreen() {
  const { emailId = '' } = useParams()
  const data = useManagement()
  const [email, setEmail] = useState<BuildingEmailRow | null | undefined>(undefined)
  const [facts, setFacts] = useState<EmailFacts | null>(null)
  const [sent, setSent] = useState<Sent | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    emailById(emailId)
      .then((row) => {
        if (!live) return
        setEmail(row)
        setFacts(row?.facts ?? null)
      })
      .catch(() => live && setEmail(null))
    return () => {
      live = false
    }
  }, [emailId])

  const back = email?.job_id ? `/management/jobs/${email.job_id}` : '/management'
  const header = (
    <div className="mg-header">
      <ButtonLink to={back} size="sm" variant="ghost" icon={<Icon name="back" size={16} />}>
        Back
      </ButtonLink>
      <Mono size="sm">Building management</Mono>
    </div>
  )
  if (email === undefined) return <FieldLayout header={header}><Quiet>Loading the email…</Quiet></FieldLayout>
  if (email === null || !facts) return <FieldLayout header={header}><Quiet>This email is not there, or not one you may read.</Quiet></FieldLayout>

  const draft = email.status === 'draft' && !sent
  const valid = emailFactsSchema.safeParse(facts)
  const preview = composeEmail({ facts, from: 'Arbio Property Management', onCall: null })
  const answer = answerLine(email, data.now)

  async function send() {
    if (!valid.success) return setError('Please fill every field; only our call may stay empty.')
    setBusy(true)
    setError(null)
    const result = await sendEmail(email!.id, valid.data)
    setBusy(false)
    if (result.ok) setSent(result.sent)
    else setError(result.error)
  }

  return (
    <FieldLayout header={header}>
      <div className="mg-page">
        <div className="bm-mail-meta">
          <Text size="xs" tone="sec">
            <b>To</b> {email.to_name} · {email.to_address}
          </Text>
          <Text size="xs" tone="sec">
            <b>Subject</b> {preview.subject}
          </Text>
          <Pill tone={sent ? 'wait' : STATUS_LOOK[email.status].tone} style={{ alignSelf: 'flex-start' }}>
            {sent ? STATUS_LOOK.sent.label : STATUS_LOOK[email.status].label}
          </Pill>
        </div>

        {draft ? (
          <form
            className="mg-stack-12"
            aria-label="Emergency email"
            onSubmit={(e) => {
              e.preventDefault()
              void send()
            }}
          >
            {EDITABLE.map((key) =>
              key === 'found' || key === 'call' ? (
                <TextArea key={key} label={FACT_LABEL[key]} rows={2} value={facts[key] ?? ''} onChange={(e) => setFacts({ ...facts, [key]: e.target.value })} />
              ) : (
                <Input key={key} label={FACT_LABEL[key]} value={facts[key]} onChange={(e) => setFacts({ ...facts, [key]: e.target.value })} />
              ),
            )}
            <Text size="xs" tone="muted">
              The email adds a link to a reply form: no login needed, one answer, and it goes straight to the cases.
            </Text>
            {error && (
              <Text role="alert" style={{ fontWeight: 600 }}>
                {error}
              </Text>
            )}
            <Button type="submit" variant="primary" size="lg" block disabled={busy}>
              {busy ? 'Sending…' : 'Send email'}
            </Button>
          </form>
        ) : (
          <Card className="bm-mail">
            <div className="bm-mail-top">
              <span className="disp" style={{ fontSize: 22, letterSpacing: '-0.04em' }}>
                Arbio
              </span>
              <Pill tone="urgent">Building emergency</Pill>
            </div>
            <div className="bm-mail-body">
              <pre className="bm-pre">{preview.body}</pre>
            </div>
          </Card>
        )}

        {sent && (
          <Card className="mg-card" role="status" aria-label="Email sent">
            <Text className="mg-strong">
              Sent to {sent.to} · {dayTime(sent.sentAt)}
            </Text>
            <Text size="sm" tone="sec">
              Your answer arrives on the cases as soon as the building management uses the link.
            </Text>
            {sent.replyUrl && (
              <ButtonLink to={new URL(sent.replyUrl).pathname} size="sm" target="_blank" rel="noreferrer">
                Open the reply form (demo: the email went to the test outbox)
              </ButtonLink>
            )}
          </Card>
        )}
        {!sent && email.sent_at && (
          <Text size="sm" tone="sec">
            Sent {dayTime(email.sent_at)}
          </Text>
        )}
        {answer && (
          <Card className="mg-card" aria-label="Building management answered">
            <Text className="mg-strong">Building management answered: {answer}</Text>
            {(email.reply_company || email.reply_name) && (
              <Text size="sm" tone="sec">
                {[email.reply_company, email.reply_name].filter(Boolean).join(' · ')}
              </Text>
            )}
            {email.reply_note && <Text size="sm">{email.reply_note}</Text>}
          </Card>
        )}
      </div>
    </FieldLayout>
  )
}
