// The case itself (design/screens/Admin-Ticket, centre column): who talks to
// the guest, the conversation and timeline, the handover note, and the
// composer. Takes props and reaches no module, so it can be rendered alone.
import { useState, type FormEvent, type ReactNode } from 'react'
import { brainNodeUrl } from '../../../domain/playbook'
import { Avatar, Bubble, Button, ButtonLink, Card, CaseStatusPill, Display, Input, Mono, Orb, Pill, SysLine, Text, TextArea, UrgencyPill } from '../../ui'
import type { Stay } from './data'
import { EmailLetter } from './EmailLetter'
import { languageLine, languageName } from './logic/calls'
import type { CaseActions } from './logic/caseActions'
import type { CaseRow } from './logic/cases'
import { NEEDS_YOU_REASON } from './logic/labels'
import { clockTime } from './logic/time'
import type { MessageRow, TimelineItem } from './logic/timeline'

/** How a colleague asks the agent to change its draft: Shorter, Warmer, or into the guest's language. */
export type DraftChange = 'shorter' | 'warmer' | 'translate'

export type CaseViewProps = {
  /** The case page's tabs, shown at the top (package 17). */
  tabs?: ReactNode
  c: CaseRow
  stay: Stay | undefined
  /** The colleague holding the conversation, when one does. */
  holderName: string | null
  myName: string
  actions: CaseActions
  timeline: TimelineItem[]
  /** The agent's open draft, offered once you hold the conversation. */
  draft: MessageRow | null
  /** The language the guest writes in (ISO 639-1); null when unsure. */
  guestLanguage: string | null
  /** The guest's messages in English, by timeline key, when she writes another language. */
  translations: ReadonlyMap<string, string>
  busy: boolean
  error: string | null
  onTakeOver(): void
  onHandBack(): void
  /** `edited` only when the colleague changed the draft's text. */
  onSendDraft(draftId: string, edited: string | undefined): void
  onDismissDraft(draftId: string): void
  onReply(text: string): void
  /** Call guest: starts a call in Live assist. */
  onCallGuest(): void
  /** The draft's text changed by the agent; null when it could not. */
  onChangeDraft(text: string, how: DraftChange): Promise<string | null>
  /** Close the case without waiting for guest confirmation, recording why (decision D3). */
  onResolve(reason: string): Promise<boolean> | void
}

export function CaseView(props: CaseViewProps) {
  const { c, stay, actions, holderName } = props
  const guest = stay?.guestName ?? 'Guest'
  const [resolving, setResolving] = useState(false)
  const [reason, setReason] = useState('')

  const submitResolve = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = reason.trim()
    if (!trimmed) return
    const ok = await props.onResolve(trimmed)
    if (ok !== false) {
      setReason('')
      setResolving(false)
    }
  }

  return (
    <section aria-label="Conversation" className="adm-conversation">
      {props.tabs}
      <header className="adm-case-head">
        <Avatar name={guest} size="lg" />
        <span className="adm-stack-2" style={{ flex: 1, minWidth: 180 }}>
          <Display size={20} as="h1">
            {c.title}
          </Display>
          <Text size="sm" tone="sec">
            {c.id} · {guest}
            {stay ? ` · ${stay.unitName}` : ''}
            {props.guestLanguage ? ` · ${languageLine(props.guestLanguage)}` : ''}
          </Text>
        </span>
        <CaseStatusPill status={c.status} />
        <UrgencyPill urgency={c.urgency} />
        {actions.callGuest && (
          <Button size="sm" disabled={props.busy} onClick={props.onCallGuest}>
            Call guest
          </Button>
        )}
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
        {actions.resolve && (
          <Button size="sm" variant="ghost" disabled={props.busy} onClick={() => setResolving((open) => !open)}>
            Resolve case
          </Button>
        )}
      </header>

      {resolving && actions.resolve && (
        <Card style={{ padding: 14 }}>
          <form className="adm-stack-8" onSubmit={(e) => void submitResolve(e)} aria-label="Resolve case">
            <Input
              label="Reason for closing"
              hint="Recorded on the case timeline. The guest sees that their request is closed."
              placeholder="e.g. Spoke by phone, guest is inside"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={props.busy}
            />
            <div className="adm-row-8" style={{ justifyContent: 'flex-end' }}>
              <Button
                size="sm"
                variant="ghost"
                disabled={props.busy}
                onClick={() => {
                  setResolving(false)
                  setReason('')
                }}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" variant="primary" disabled={props.busy || !reason.trim()}>
                Confirm resolve
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Text size="sm" tone="sec" role="status" className="adm-holder">
        {actions.heldBy === 'agent' && 'The agent is talking to the guest.'}
        {actions.heldBy === 'me' && 'You are talking to the guest. The agent suggests drafts.'}
        {actions.heldBy === 'colleague' && `${holderName ?? 'A colleague'} is talking to the guest.`}
      </Text>

      <ol className="adm-thread" aria-label="Conversation and timeline">
        {props.timeline.map((item) => (
          <li key={item.key} className="adm-thread-item">
            <TimelineEntry item={item} english={props.translations.get(item.key)} language={props.guestLanguage} />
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

function TimelineEntry({ item, english, language }: { item: TimelineItem; english: string | undefined; language: string | null }) {
  if (item.type === 'event') {
    return (
      <div className="adm-stack-4">
        <SysLine>
          {clockTime(item.at)} · {item.summary}
          {item.internal ? ' · internal' : ''}
        </SysLine>
        {item.citations && item.citations.length > 0 && (
          <div className="adm-row-8 adm-wrap" role="group" aria-label="Playbook sources used" style={{ justifyContent: 'center' }}>
            {item.citations.map((src) => (
              <ButtonLink key={src.id} size="sm" variant="ghost" to={brainNodeUrl(src.id)}>
                {src.title}
                {src.needsChecking ? ' · check' : ''}
              </ButtonLink>
            ))}
          </div>
        )}
        {item.email && (
          <details className="adm-email-event">
            <summary className="t-sm">Read the email to {item.email.to}</summary>
            <EmailLetter {...item.email} />
          </details>
        )}
      </div>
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
  const label = [item.author, english ? 'translated' : null, item.internal ? 'internal' : null, item.draft ? `draft ${item.draft}` : null, clockTime(item.at)]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="adm-msg" style={{ alignItems: ours ? 'flex-end' : 'flex-start' }}>
      <Text size="xs" tone="muted">
        {label}
      </Text>
      <Bubble from={item.from === 'guest' ? 'guest' : item.from === 'agent' ? 'agent' : 'human'} className={item.draft ? 'adm-draft' : undefined}>
        {english ?? item.body}
      </Bubble>
      {english && (
        <Text size="xs" tone="muted" lang={language ?? undefined}>
          {item.body}
        </Text>
      )}
    </div>
  )
}

function Composer(props: CaseViewProps) {
  const { actions, draft } = props
  if (actions.answerDraft && draft) return <DraftComposer key={draft.id} {...props} draft={draft} />
  if (actions.reply) return <ReplyComposer {...props} />
  return null
}

function DraftComposer({ draft, myName, busy, guestLanguage, onSendDraft, onDismissDraft, onChangeDraft }: CaseViewProps & { draft: MessageRow }) {
  const [text, setText] = useState(draft.body)
  const [changing, setChanging] = useState<DraftChange | null>(null)
  const change = async (how: DraftChange) => {
    if (!text.trim()) return
    setChanging(how)
    const changed = await onChangeDraft(text.trim(), how)
    setChanging(null)
    if (changed) setText(changed)
  }
  const changes: { how: DraftChange; label: string }[] = [
    { how: 'shorter', label: 'Shorter' },
    { how: 'warmer', label: 'Warmer' },
    ...(guestLanguage && guestLanguage !== 'en' ? [{ how: 'translate' as const, label: languageName(guestLanguage) }] : []),
  ]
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
        <span className="adm-row-8 adm-wrap" role="group" aria-label="Change the draft">
          {changes.map((c) => (
            <Button key={c.how} size="sm" disabled={busy || changing !== null || !text.trim()} onClick={() => void change(c.how)}>
              {changing === c.how ? `${c.label}…` : c.label}
            </Button>
          ))}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDismissDraft(draft.id)}>
            Dismiss draft
          </Button>
        </span>
        <Button type="submit" variant="primary" disabled={busy || changing !== null || !text.trim()}>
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
