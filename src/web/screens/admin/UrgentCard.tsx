// One Urgent now card on the Overview (design/screens/Admin-Today): what
// happened on the left (a link to the case), and on the right what to do
// without leaving the page: the agent's next step, the key box code, the
// agent's drafted reply. Takes props and reaches no module.
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Avatar, Button, ButtonLink, Display, Icon, Input, Mono, Pill, Text } from '../../ui'
import type { UrgentCardActions } from './logic/caseActions'
import type { CaseRow } from './logic/cases'

export type UrgentCardProps = {
  c: CaseRow
  guestName: string | null
  unitName: string | null
  /** "waiting outside · 14 min", "25 min overdue". */
  wait: string
  actions: UrgentCardActions
  /** The agent's open draft for this case. */
  draft: { id: string; body: string } | null
  busy: boolean
  error: string | null
  onApprove(actionId: string): void
  onTakeOver(): void
  onKeyBox(): void
  onCallGuest(): void
  /** With a draft: send it, `edited` only when the text changed. Without: write to the guest. */
  onSend(text: string, draft: { id: string; edited: boolean } | null): void
}

export function UrgentCard(props: UrgentCardProps) {
  const { c, actions, busy } = props
  const guest = props.guestName ?? 'the guest'
  const primary = actions.primary
  return (
    <article className="adm-urgent" aria-label={`Urgent: ${c.title}`}>
      <Link to={`/admin/cases/${c.id}`} className="adm-urgent-what">
        <span className="adm-row-8 adm-wrap">
          <Pill tone="urgent">Urgent · at once</Pill>
          <Mono size="sm" className="adm-danger">
            {props.wait}
          </Mono>
        </span>
        <Display size={24} as="h3">
          {c.title}
        </Display>
        {c.handover_note && (
          <Text size="sm" tone="sec" className="adm-clamp-2">
            {c.handover_note}
          </Text>
        )}
        <Text size="xs" tone="muted" style={{ marginTop: 'auto' }}>
          {[c.id, props.guestName, props.unitName].filter(Boolean).join(' · ')}
        </Text>
      </Link>

      <div className="adm-urgent-do">
        <div className="adm-row-6 adm-wrap" role="group" aria-label={`Act on ${c.id}`}>
          {primary?.kind === 'approve' && (
            <Button variant="brand" size="sm" disabled={busy} onClick={() => props.onApprove(primary.actionId)}>
              {primary.label}
            </Button>
          )}
          {primary?.kind === 'takeOver' && (
            <Button variant="brand" size="sm" disabled={busy} onClick={props.onTakeOver}>
              {primary.label}
            </Button>
          )}
          {actions.keyBox && (
            <Button variant="secondary" size="sm" disabled={busy} onClick={props.onKeyBox}>
              Send key box code
            </Button>
          )}
          {actions.takeOver && (
            <Button variant="secondary" size="sm" disabled={busy} onClick={props.onTakeOver}>
              Take over
            </Button>
          )}
          <ButtonLink to={`/admin/cases/${c.id}`} variant="secondary" size="sm">
            Open case
          </ButtonLink>
          {actions.callGuest && (
            <Button variant="secondary" size="sm" disabled={busy} icon={<Icon name="call" size={15} />} label={`Call ${guest}`} onClick={props.onCallGuest} />
          )}
        </div>
        {actions.write && <ReplyField key={props.draft?.id ?? 'none'} {...props} guest={guest} />}
        {props.error && (
          <Text role="alert" size="sm" className="ui-error">
            {props.error}
          </Text>
        )}
      </div>
    </article>
  )
}

function ReplyField({ draft, busy, guest, onSend }: UrgentCardProps & { guest: string }) {
  const [text, setText] = useState(draft?.body ?? '')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const body = text.trim()
    if (!body) return
    onSend(body, draft ? { id: draft.id, edited: body !== draft.body.trim() } : null)
    if (!draft) setText('')
  }
  return (
    <form className="adm-stack-6" onSubmit={submit}>
      <div className="adm-urgent-reply">
        <Avatar name={guest} size="sm" />
        <Input className="adm-urgent-input" label={`Reply to ${guest}`} hideLabel size="sm" value={text} placeholder={`Reply to ${guest}…`} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" variant="primary" size="sm" disabled={busy || !text.trim()} icon={<Icon name="send" size={16} />} label={`Send reply to ${guest}`} />
      </div>
      {draft && (
        <Text size="xs" tone="muted">
          Reply drafted by the agent · edit and send
        </Text>
      )}
    </form>
  )
}
