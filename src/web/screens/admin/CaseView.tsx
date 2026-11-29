// The case workspace: ONLY the live chat box on the left and the AI summary on
// the right — no outer top header bar. Queue/stepper sit cleanly inside the chat
// header above the title + smaller status line; Call guest, Resolve case, and
// Take over sit together at the bottom of the chat box.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { brainNodeUrl } from '../../../domain/playbook'
import { Bubble, Button, ButtonLink, Card, CaseStatusPill, Display, Icon, Input, Orb, Pill, SysLine, Text, TextArea, UrgencyPill } from '../../ui'
import type { Stay } from './data'
import { StoredPhotos } from '../../photos'
import { EmailLetter } from './EmailLetter'
import { languageLine, languageName } from './logic/calls'
import type { CaseActions } from './logic/caseActions'
import type { CaseRow } from './logic/cases'
import { NEEDS_YOU_REASON } from './logic/labels'
import { clockTime } from './logic/time'
import type { MessageRow, PriorCaseThread, TimelineItem } from './logic/timeline'

/** How a colleague asks the agent to change its draft: Shorter, Warmer, or into the guest's language. */
export type DraftChange = 'shorter' | 'warmer' | 'translate'

export type CaseViewProps = {
  /** Queue button + prev/next conversation stepper, tucked inside the chat header. */
  headerStart?: ReactNode
  /** Optional right-hand panel (AI summary + optional details tab). */
  side?: ReactNode
  /** Earlier/other cases on the same stay, collapsed by default for progressive disclosure. */
  priorCases?: readonly PriorCaseThread[]
  /** Optional fallback handover summary when the operator takes over a case without a saved handover_note. */
  handoverFallback?: string | null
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

const isPlainEvent = (item: TimelineItem) =>
  item.type === 'event' && !item.citations?.length && !item.email

export function CaseView(props: CaseViewProps) {
  const { c, stay, actions, holderName, priorCases = [] } = props
  const guest = stay?.guestName ?? 'Guest'
  const [resolving, setResolving] = useState(false)
  const [reason, setReason] = useState('')
  const [showActivity, setShowActivity] = useState(false)
  const threadRef = useRef<HTMLOListElement>(null)

  const hiddenEventCount = props.timeline.filter(isPlainEvent).length
  const visibleTimeline = props.timeline.filter((item) => {
    if (isPlainEvent(item)) return showActivity
    // Keep open/internal drafts out of the live feed until the operator holds the conversation.
    if (item.type === 'message' && item.draft && actions.heldBy !== 'me') return false
    return true
  })

  // Short handover note appears once the operator takes over the conversation.
  const handoverText = actions.heldBy === 'me' ? (c.handover_note || props.handoverFallback || null) : null

  // Keep the latest message in view when opening a case or when new items land.
  useEffect(() => {
    const el = threadRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [c.id, visibleTimeline.length, actions.heldBy])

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
    <div className="adm-case-main">
      <div className={props.side ? 'adm-case-workspace' : 'adm-case-workspace is-single'}>
        <section aria-label="Conversation" className="adm-conversation">
          {/* Unified Chat Header: Queue/Next micro-bar + Title + smaller live status line */}
          <header className="adm-chat-head">
            <div className="adm-chat-toprow">
              <div className="adm-row-8" style={{ minWidth: 0 }}>
                {props.headerStart}
              </div>
              <div className="adm-row-6" style={{ flex: 'none' }}>
                <UrgencyPill urgency={c.urgency} />
                {hiddenEventCount > 0 && (
                  <Button size="sm" variant="ghost" className="adm-activity-toggle" onClick={() => setShowActivity((v) => !v)}>
                    {showActivity ? 'Hide activity' : `Activity (${hiddenEventCount})`}
                  </Button>
                )}
              </div>
            </div>

            <div className="adm-chat-titleblock">
              <Display size={20} as="h1" className="adm-chat-title">
                {c.title}
              </Display>
              <div className="adm-chat-statusline">
                <span className={actions.heldBy === 'me' ? 'adm-holder-dot is-mine' : 'adm-holder-dot'} aria-hidden="true" />
                <Text size="xs" tone="muted" role="status" className="adm-holder">
                  {actions.heldBy === 'agent' && 'The agent is talking to the guest.'}
                  {actions.heldBy === 'me' && 'You are talking to the guest. The agent suggests drafts.'}
                  {actions.heldBy === 'colleague' && `${holderName ?? 'A colleague'} is talking to the guest.`}
                </Text>
                <Text size="xs" tone="muted" className="adm-chat-submeta">
                  · {guest}
                  {stay ? ` · ${stay.unitName}` : ''}
                  {props.guestLanguage ? ` · ${languageLine(props.guestLanguage)}` : ''}
                </Text>
              </div>
            </div>
          </header>

          <ol ref={threadRef} className="adm-thread" aria-label="Conversation and timeline">
            {priorCases.map((prior) => (
              <li key={prior.caseId} className="adm-thread-item">
                <details className="adm-prior-case">
                  <summary className="adm-prior-summary">
                    <span className="adm-row-8" style={{ minWidth: 0 }}>
                      {prior.status && <CaseStatusPill status={prior.status} />}
                      <Text size="sm" tone="sec" className="adm-ellipsis">
                        {prior.caseId}
                        {prior.title ? ` · ${prior.title}` : ''}
                      </Text>
                      <Text size="xs" tone="muted" style={{ flex: 'none' }}>
                        {prior.items.length} {prior.items.length === 1 ? 'message' : 'messages'}
                      </Text>
                    </span>
                    <span className="adm-row-6 t-xs muted" style={{ flex: 'none' }}>
                      History
                      <Icon name="chevron" size={13} />
                    </span>
                  </summary>
                  <div className="adm-prior-body">
                    {prior.items.map((item) => (
                      <TimelineEntry key={item.key} item={item} english={props.translations.get(item.key)} language={props.guestLanguage} />
                    ))}
                  </div>
                </details>
              </li>
            ))}

            {visibleTimeline.map((item) => (
              <li key={item.key} className="adm-thread-item">
                <TimelineEntry item={item} english={props.translations.get(item.key)} language={props.guestLanguage} />
              </li>
            ))}
          </ol>

          {props.error && (
            <Text role="alert" size="sm" className="ui-error adm-conv-error">
              {props.error}
            </Text>
          )}

          {handoverText && (
            <aside className="adm-handover-strip" aria-label="Handover note">
              <Orb state="think" size={22} />
              <span className="adm-stack-2" style={{ minWidth: 0, flex: 1 }}>
                <Text size="sm" className="adm-measure">
                  <b style={{ fontWeight: 600 }}>Agent handover:</b> {handoverText}
                </Text>
                {c.needs_you_reason && (
                  <Text size="xs" tone="muted">
                    Reason: {NEEDS_YOU_REASON[c.needs_you_reason]}
                  </Text>
                )}
              </span>
            </aside>
          )}

          {resolving && actions.resolve && (
            <div className="adm-resolve-bar">
              <Card className="adm-resolve-card">
                <form className="adm-stack-8" onSubmit={(e) => void submitResolve(e)} aria-label="Resolve case">
                  <Input
                    label="Reason for closing"
                    size="sm"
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
            </div>
          )}

          <BottomBar
            {...props}
            resolving={resolving}
            onToggleResolve={() => setResolving((open) => !open)}
          />
        </section>

        {props.side}
      </div>
    </div>
  )
}

function TimelineEntry({ item, english, language }: { item: TimelineItem; english: string | undefined; language: string | null }) {
  if (item.type === 'event') {
    return (
      <div className="adm-stack-4">
        <SysLine className="adm-sysline-calm">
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
      <SysLine className="adm-sysline-calm">
        {clockTime(item.at)} · {item.author}: {item.body}
      </SysLine>
    )
  }
  const label = [item.author, english ? 'translated' : null, item.internal ? 'internal' : null, item.draft ? `draft ${item.draft}` : null, clockTime(item.at)]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="adm-msg" style={{ alignItems: ours ? 'flex-end' : 'flex-start' }}>
      <Text size="xs" tone="muted" className="adm-msg-label">
        {label}
      </Text>
      {item.photos.length > 0 && <StoredPhotos paths={item.photos} alt="Guest photo" size={120} />}
      {(item.body || english) && (
        <Bubble
          from={item.from === 'guest' ? 'guest' : item.from === 'agent' ? 'agent' : 'human'}
          className={item.draft ? 'adm-bubble adm-draft' : 'adm-bubble'}
        >
          {english ?? item.body}
        </Bubble>
      )}
      {english && (
        <Text size="xs" tone="muted" lang={language ?? undefined}>
          {item.body}
        </Text>
      )}
    </div>
  )
}

function BottomBar(props: CaseViewProps & { resolving: boolean; onToggleResolve(): void }) {
  const { actions, draft, holderName } = props
  const secondaryActions = (
    <div className="adm-row-6 adm-wrap">
      {actions.callGuest && (
        <Button size="sm" variant="ghost" icon={<Icon name="call" size={13} />} disabled={props.busy} onClick={props.onCallGuest}>
          Call guest
        </Button>
      )}
      {actions.resolve && (
        <Button size="sm" variant="ghost" disabled={props.busy} onClick={props.onToggleResolve}>
          Resolve case
        </Button>
      )}
      {actions.handBack && (
        <Button size="sm" variant="ghost" disabled={props.busy} onClick={props.onHandBack}>
          Hand back to the agent
        </Button>
      )}
    </div>
  )

  if (actions.answerDraft && draft) {
    return (
      <div className="adm-bottom-stack">
        <DraftComposer key={draft.id} {...props} draft={draft} />
        {(actions.callGuest || actions.resolve || actions.handBack) && <div className="adm-bottom-secondary">{secondaryActions}</div>}
      </div>
    )
  }

  if (actions.reply) {
    return (
      <div className="adm-bottom-stack">
        <ReplyComposer {...props} />
        {(actions.callGuest || actions.resolve || actions.handBack) && <div className="adm-bottom-secondary">{secondaryActions}</div>}
      </div>
    )
  }

  if (actions.takeOver || actions.callGuest || actions.resolve) {
    return (
      <div className="adm-takeover-bar">
        {secondaryActions}
        {actions.takeOver && (
          <Button variant="brand" className="adm-cta-primary" disabled={props.busy} onClick={props.onTakeOver}>
            {actions.heldBy === 'colleague' ? `Take over from ${holderName ?? 'a colleague'}` : 'Take over'}
          </Button>
        )}
      </div>
    )
  }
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
    <form className="adm-composer is-draft" onSubmit={submit} aria-label="Answer with the draft">
      <TextArea label="Agent draft" hint="Edit before sending. Internal until you send it." rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="adm-between adm-wrap">
        <span className="adm-row-8 adm-wrap" role="group" aria-label="Change the draft">
          {changes.map((c) => (
            <Button key={c.how} size="sm" variant="ghost" disabled={busy || changing !== null || !text.trim()} onClick={() => void change(c.how)}>
              {changing === c.how ? `${c.label}…` : c.label}
            </Button>
          ))}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDismissDraft(draft.id)}>
            Dismiss draft
          </Button>
        </span>
        <span className="adm-row-8">
          <span className="adm-vis-hint t-xs muted">
            <Icon name="eye" size={13} />
            Guest sees this
          </span>
          <Button type="submit" variant="brand" className="adm-cta-primary" disabled={busy || changing !== null || !text.trim()}>
            Send as {firstName(myName)}
          </Button>
        </span>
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
      <div className="adm-between adm-wrap">
        <Pill tone="agent">The guest sees this</Pill>
        <Button type="submit" variant="brand" className="adm-cta-primary" disabled={busy || !text.trim()}>
          Send as {firstName(myName)}
        </Button>
      </div>
    </form>
  )
}

const firstName = (name: string) => name.split(' ')[0] || 'me'
