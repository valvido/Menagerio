// The case itself (design/screens/Admin-Ticket, centre column): who talks to
// the guest, the conversation and timeline, the handover note, and the
// composer. Takes props and reaches no module, so it can be rendered alone.
import { useState, type FormEvent } from 'react'
import { Avatar, Bubble, Button, Card, CaseStatusPill, Display, Mono, Orb, Pill, SysLine, Text, TextArea, UrgencyPill } from '../../ui'
import type { Stay } from './data'
import type { CaseActions } from './logic/caseActions'
import type { CaseRow } from './logic/cases'
import { NEEDS_YOU_REASON } from './logic/labels'
import { clockTime } from './logic/time'
import type { MessageRow, TimelineItem } from './logic/timeline'

export type CaseViewProps = {
  c: CaseRow
  stay: Stay | undefined
  /** The colleague holding the conversation, when one does. */
  holderName: string | null
  myName: string
  actions: CaseActions
  timeline: TimelineItem[]
  /** The agent's open draft, offered once you hold the conversation. */
  draft: MessageRow | null
  busy: boolean
  error: string | null
  onTakeOver(): void
  onHandBack(): void
  /** `edited` only when the colleague changed the draft's text. */
  onSendDraft(draftId: string, edited: string | undefined): void
  onDismissDraft(draftId: string): void
  onReply(text: string): void
}

export function CaseView(props: CaseViewProps) {
  const { c, stay, actions, holderName } = props
  const guest = stay?.guestName ?? 'Guest'
  return (
    <section aria-label="Conversation" className="adm-conversation">
      <header className="adm-case-head">
        <Avatar name={guest} size="lg" />
        <span className="adm-stack-2" style={{ flex: 1, minWidth: 180 }}>
          <Display size={20} as="h1">
            {c.title}
          </Display>
          <Text size="sm" tone="sec">
            {c.id} · {guest}
            {stay ? ` · ${stay.unitName}` : ''}
          </Text>
        </span>
        <CaseStatusPill status={c.status} />
        <UrgencyPill urgency={c.urgency} />
        {actions.takeOver && (
          <Button variant="primary" size="sm" disabled={props.busy} onClick={props.onTakeOver}>
            {actions.heldBy === 'colleague' ? `Take over from ${holderName ?? 'a colleague'}` : 'Take over'}
          </Button>
        )}
        {actions.handBack && (
          <Button size="sm" disabled={props.busy} onClick={props.onHandBack}>
            Hand back to the agent
          </Button>
        )}
      </header>

      <Text size="sm" tone="sec" role="status" className="adm-holder">
        {actions.heldBy === 'agent' && 'The agent is talking to the guest.'}
        {actions.heldBy === 'me' && 'You are talking to the guest. The agent suggests drafts.'}
        {actions.heldBy === 'colleague' && `${holderName ?? 'A colleague'} is talking to the guest.`}
      </Text>

      <ol className="adm-thread" aria-label="Conversation and timeline">
        {props.timeline.map((item) => (
          <li key={item.key} className="adm-thread-item">
            <TimelineEntry item={item} />
          </li>
        ))}
        {c.handover_note && (
          <li className="adm-thread-item">
            <Card className="adm-handover" aria-label="Handover note">
              <Orb state="think" size={28} />
              <span className="adm-stack-4">
                <Text size="sm">
                  <b style={{ fontWeight: 600 }}>Handover note.</b> {c.handover_note}
                </Text>
                {c.needs_you_reason && (
                  <Mono size="sm" className="muted">
                    Reason: {NEEDS_YOU_REASON[c.needs_you_reason]}
                  </Mono>
                )}
              </span>
            </Card>
          </li>
        )}
      </ol>

      {props.error && (
        <Text role="alert" size="sm" className="ui-error">
          {props.error}
        </Text>
      )}

      <Composer {...props} />
    </section>
  )
}

function TimelineEntry({ item }: { item: TimelineItem }) {
  if (item.type === 'event') {
    return (
      <SysLine>
        {clockTime(item.at)} · {item.summary}
        {item.internal ? ' · internal' : ''}
      </SysLine>
    )
  }
  const ours = item.from !== 'guest'
  if (item.from === 'system') {
    return (
      <SysLine>
        {clockTime(item.at)} · {item.author}: {item.body}
      </SysLine>
    )
  }
  const label = [item.author, item.internal ? 'internal' : null, item.draft ? `draft ${item.draft}` : null, clockTime(item.at)]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="adm-msg" style={{ alignItems: ours ? 'flex-end' : 'flex-start' }}>
      <Text size="xs" tone="muted">
        {label}
      </Text>
      <Bubble from={item.from === 'guest' ? 'guest' : item.from === 'agent' ? 'agent' : 'human'} className={item.draft ? 'adm-draft' : undefined}>
        {item.body}
      </Bubble>
    </div>
  )
}

function Composer(props: CaseViewProps) {
  const { actions, draft } = props
  if (actions.answerDraft && draft) return <DraftComposer key={draft.id} {...props} draft={draft} />
  if (actions.reply) return <ReplyComposer {...props} />
  return null
}

function DraftComposer({ draft, myName, busy, onSendDraft, onDismissDraft }: CaseViewProps & { draft: MessageRow }) {
  const [text, setText] = useState(draft.body)
  const edited = text.trim() !== draft.body.trim()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    onSendDraft(draft.id, edited ? text.trim() : undefined)
  }
  return (
    <form className="adm-composer" onSubmit={submit} aria-label="Answer with the draft">
      <TextArea label="Agent draft" hint="Edit before sending. Internal until you send it." rows={4} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="adm-between">
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDismissDraft(draft.id)}>
          Dismiss draft
        </Button>
        <Button type="submit" variant="primary" disabled={busy || !text.trim()}>
          Send as {firstName(myName)}
        </Button>
      </div>
    </form>
  )
}

function ReplyComposer({ myName, busy, onReply }: CaseViewProps) {
  const [text, setText] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    onReply(text.trim())
    setText('')
  }
  return (
    <form className="adm-composer" onSubmit={submit} aria-label="Reply">
      <TextArea label="Reply to the guest" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="adm-between">
        <Pill tone="agent">The guest sees this</Pill>
        <Button type="submit" variant="primary" disabled={busy || !text.trim()}>
          Send as {firstName(myName)}
        </Button>
      </div>
    </form>
  )
}

const firstName = (name: string) => name.split(' ')[0] || 'me'
