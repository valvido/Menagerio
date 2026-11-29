import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { ApiError, send, type EventToSend } from '../../api'
import { useLive } from '../../live'
import { Attn, Avatar, Button, ButtonLink, CaseStatusPill, Display, Icon, Mono, Row, SegmentedToggle, Text, TextLink, UrgencyPill, usePhone } from '../../ui'
import { callsApi } from './callsApi'
import { CaseBrief } from './CaseBrief'
import { CaseJobs } from './CaseJobs'
import { CaseView, type DraftChange } from './CaseView'
import { CaseWorkflow } from './CaseWorkflow'
import { teamLabel } from '../../../domain/teams'
import { useAdmin, useCaseThread, type AdminData } from './data'
import { briefInput } from './logic/brief'
import { caseActions } from './logic/caseActions'
import { casesForDesk, casesInProgress, needsYouQueue, type CaseRow } from './logic/cases'
import { signInTrouble } from './logic/signIn'
import { JOB_KIND } from './logic/labels'
import { ago, clockTime } from './logic/time'
import { guestLanguage, messagesToTranslate, translatedById } from './logic/language'
import { caseTimeline, openDraft, splitPriorCases, type MessageRow } from './logic/timeline'
import { languageApi } from './languageApi'

type Queue = 'needs' | 'open' | 'resolved'
const QUEUES: readonly Queue[] = ['needs', 'open', 'resolved']
type SideTab = 'summary' | 'details'

/**
 * Cases: live guest ↔ agent conversation on the left (with Take over at the bottom),
 * AI summary on the right (with secondary case details tucked behind a tab), and a
 * slide-over Queue drawer with Needs you / Open / Resolved tabs.
 */
export function CaseScreen() {
  const data = useAdmin()
  const { id } = useParams()
  const navigate = useNavigate()
  const mine = casesForDesk(data.me.desk, data.me.teamId, data)
  const needs = needsYouQueue(mine)
  const open = [...needs, ...casesInProgress(mine)]
  const resolved = mine.filter((c) => c.status === 'resolved').sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
  // The tab is in the address (?queue=), so the Overview's cards open it and Back returns to it.
  // Without one: Needs you for Guest Communication, else Open. (Urgent things have their own page, /admin/urgent.)
  const [params, setParams] = useSearchParams()
  const asked = params.get('queue') as Queue | null
  const queue: Queue = asked && QUEUES.includes(asked) ? asked : data.me.desk === 'guest_communication' ? 'needs' : 'open'
  const setQueue = (next: Queue) =>
    setParams(
      (p) => {
        p.set('queue', next)
        return p
      },
      { replace: true },
    )
  const suffix = `?queue=${queue}`
  const [drawerOpen, setDrawerOpen] = useState(false)
  const current = data.cases.find((c) => c.id === id)
  const phone = usePhone()

  useEffect(() => {
    if (!drawerOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawerOpen])

  const queueItems = queue === 'needs' ? needs : queue === 'resolved' ? resolved : open
  const activeList = id && needs.some((c) => c.id === id) ? needs : id && resolved.some((c) => c.id === id) ? resolved : open
  const currentIdx = id ? activeList.findIndex((c) => c.id === id) : -1

  const stepCase = (delta: -1 | 1) => {
    if (activeList.length === 0) return
    const nextIdx = currentIdx === -1 ? 0 : (currentIdx + delta + activeList.length) % activeList.length
    const next = activeList[nextIdx]
    if (next) void navigate(`/admin/cases/${next.id}`)
  }

  // Landing on /admin/cases without an open case: show the queue inline.
  if (id === undefined) {
    return (
      <div className="adm-case-screen">
        <section aria-label="Queue" className="adm-queue">
          <div className="adm-between">
            <Display size={24} as="h2">
              {queue === 'needs' ? 'Needs you' : queue === 'resolved' ? 'Resolved' : 'Open cases'}
            </Display>
            <ButtonLink to="/admin/conversations" size="sm" variant="ghost">
              Chats
            </ButtonLink>
          </div>
          <SegmentedToggle<Queue>
            label="Which cases"
            size="sm"
            value={queue}
            onChange={setQueue}
            className="adm-queue-seg"
            options={[
              { value: 'needs', label: `Needs ${needs.length}` },
              { value: 'open', label: `Open ${open.length}` },
              { value: 'resolved', label: `Resolved ${resolved.length}` },
            ]}
          />
          <QueueList cases={queueItems} current={id} data={data} suffix={suffix} />
        </section>
        {!phone && (
          <div className="adm-case-empty-stage">
            <div className="adm-side-card adm-stack-8" style={{ maxWidth: 360, textAlign: 'center', alignItems: 'center' }}>
              <Display size={20} as="h2">
                Pick a case from the queue
              </Display>
              <Text size="sm" tone="sec">
                Select an open case on the left to watch the live conversation and read the AI summary.
              </Text>
            </div>
          </div>
        )}
      </div>
    )
  }

  const headerStart = phone ? (
    <BackTo to="/admin/cases" label="Cases" />
  ) : (
    <div className="adm-thin-nav">
      <Button
        size="sm"
        variant="ghost"
        className="adm-thin-btn"
        icon={<Icon name="jobs" size={14} />}
        aria-expanded={drawerOpen}
        aria-controls="case-queue-drawer"
        onClick={() => setDrawerOpen((v) => !v)}
      >
        Queue
        <span className={needs.length > 0 ? 'adm-queue-badge is-hl' : 'adm-queue-badge'}>
          {needs.length > 0 ? needs.length : open.length}
        </span>
      </Button>
      {activeList.length > 1 && (
        <div className="adm-stepper" role="group" aria-label="Step between cases">
          <Button size="sm" variant="ghost" className="adm-step-btn" label="Previous case" icon={<Icon name="back" size={13} />} onClick={() => stepCase(-1)} />
          <span className="adm-step-count">{currentIdx === -1 ? `–/${activeList.length}` : `${currentIdx + 1}/${activeList.length}`}</span>
          <Button size="sm" variant="ghost" className="adm-step-btn" label="Next case" icon={<Icon name="forward" size={13} />} onClick={() => stepCase(1)} />
        </div>
      )}
    </div>
  )

  return (
    <div className="adm-case-screen is-focused">
      {!phone && (
        <>
          <div
            className={drawerOpen ? 'adm-drawer-backdrop is-open' : 'adm-drawer-backdrop'}
            aria-hidden="true"
            onClick={() => setDrawerOpen(false)}
          />
          <aside
            id="case-queue-drawer"
            aria-label="Queue"
            aria-hidden={!drawerOpen}
            className={drawerOpen ? 'adm-queue-drawer is-open' : 'adm-queue-drawer'}
          >
            <div className="adm-drawer-head">
              <div className="adm-between">
                <Display size={20} as="h2">
                  Case queue
                </Display>
                <div className="adm-row-6">
                  <ButtonLink to="/admin/conversations" size="sm" variant="ghost" onClick={() => setDrawerOpen(false)}>
                    Chats
                  </ButtonLink>
                  <Button size="sm" variant="ghost" icon={<Icon name="close" size={14} />} label="Close queue" onClick={() => setDrawerOpen(false)} />
                </div>
              </div>
              <SegmentedToggle<Queue>
                label="Which cases"
                size="sm"
                value={queue}
                onChange={setQueue}
                className="adm-queue-seg"
                options={[
                      { value: 'needs', label: `Needs ${needs.length}` },
                  { value: 'open', label: `Open ${open.length}` },
                  { value: 'resolved', label: `Resolved ${resolved.length}` },
                ]}
              />
            </div>
            <div className="adm-drawer-body">
              <QueueList cases={queueItems} current={id} data={data} suffix={suffix} onPick={() => setDrawerOpen(false)} />
            </div>
          </aside>
        </>
      )}

      {current ? (
        <OpenCase key={current.id} c={current} data={data} headerStart={headerStart} />
      ) : (
        <div className="adm-case-main">
          <div className="adm-case-chrome">
            <header className="adm-case-head">{headerStart}</header>
          </div>
          <div className="adm-case-empty-stage">
            <Text tone="sec">{data.loading ? 'Loading the case…' : `There is no case ${id}.`}</Text>
          </div>
        </div>
      )}
    </div>
  )
}

function QueueList({ cases, current, data, onPick, suffix = '' }: { cases: CaseRow[]; current: string | undefined; data: AdminData; onPick?: () => void; suffix?: string }) {
  if (cases.length === 0) {
    return (
      <div className="adm-queue-empty">
        <span className="adm-queue-empty-mark" aria-hidden="true">
          ✓
        </span>
        <Text size="sm" style={{ fontWeight: 600 }}>
          All caught up
        </Text>
        <Text size="xs" tone="muted">
          No cases waiting here right now.
        </Text>
      </div>
    )
  }
  return (
    <nav aria-label="Cases in the queue" className="adm-stack-4">
      {cases.map((c) => {
        const stay = c.reservation_resource_id ? data.stays.get(c.reservation_resource_id) : undefined
        const guest = stay?.guestName ?? 'Unverified contact'
        return (
          <Row
            key={c.id}
            to={`/admin/cases/${c.id}${suffix}`}
            className="adm-queue-row"
            aria-current={c.id === current ? 'page' : undefined}
            onClick={onPick}
          >
            <Avatar name={guest} size="sm" />
            <span className="adm-stack-2" style={{ flex: 1, minWidth: 0 }}>
              <span className="adm-between">
                <Text size="sm" style={{ fontWeight: 600 }}>
                  {guest}
                </Text>
                <Text size="xs" tone="muted">
                  {ago(c.updated_at, data.now)}
                </Text>
              </span>
              <Text size="xs" tone="muted">
                {c.id}
                {stay ? ` · ${stay.unitName}` : ''}
              </Text>
              <Text size="sm" className="adm-ellipsis">
                {c.title}
              </Text>
              <span className="adm-row-6 adm-wrap" style={{ marginTop: 4 }}>
                {c.status === 'needs_you' && <CaseStatusPill status="needs_you" />}
                <UrgencyPill urgency={c.urgency} />
              </span>
            </span>
          </Row>
        )
      })}
    </nav>
  )
}

/** On a phone, above an opened case or conversation: back to the list. */
export function BackTo({ to, label }: { to: string; label: string }) {
  return (
    <TextLink to={to} className="adm-back">
      <Icon name="back" size={16} />
      {label}
    </TextLink>
  )
}

const ERRORS: Record<ApiError['reason'], string> = {
  forbidden: 'That is not possible on this case any more. Someone else may have taken it over.',
  signed_out: 'Your session has ended. Sign in again.',
  unavailable: 'The server could not be reached. Try again.',
  invalid: 'That did not go through.',
}

type ToastState = { message: string; undoLabel?: string; onUndo?: () => void } | null

/** One open case: clean live conversation on the left, AI summary on the right. */
export function OpenCase({ c, data, headerStart }: { c: CaseRow; data: AdminData; headerStart?: ReactNode }) {
  const thread = useCaseThread(c)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sideTab, setSideTab] = useState<SideTab>('summary')
  const [briefSummary, setBriefSummary] = useState<string | null>(null)
  const [toast, setToast] = useState<ToastState>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const notify = (next: NonNullable<ToastState>) => {
    setToast(next)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 4500)
  }

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current)
    },
    [],
  )

  const actions = caseActions(c, data.me)
  const { priorCases, currentMessages } = useMemo(
    () => splitPriorCases(thread.messages, c.id, data.cases),
    [thread.messages, c.id, data.cases],
  )
  const timeline = useMemo(() => caseTimeline(currentMessages, thread.events), [currentMessages, thread.events])
  const fullTimeline = useMemo(() => caseTimeline(thread.messages, thread.events), [thread.messages, thread.events])
  const draft = openDraft(thread.messages.filter((m) => m.case_id === c.id))
  const stay = c.reservation_resource_id ? data.stays.get(c.reservation_resource_id) : undefined
  const jobIds = new Set(data.caseJobs.filter((l) => l.case_id === c.id).map((l) => l.job_id))
  const jobs = data.jobs.filter((j) => jobIds.has(j.id))
  const guestLine = [...thread.events].reverse().find((e) => e.visibility === 'guest')?.guest_line
  const signIn = signInTrouble(thread.events)
  const language = guestLanguage(thread.messages)
  const translations = useTranslations(thread.messages, language)
  const navigate = useNavigate()
  const holderName = c.taken_over_by_id ? data.people.get(c.taken_over_by_id)?.name ?? 'a colleague' : null
  const brief = briefInput(
    {
      title: c.title,
      guestName: stay?.guestName ?? 'Unverified contact',
      unit: stay?.unitName ?? null,
      holder: holderName ?? 'the agent',
      needsPerson: c.status === 'needs_you',
      tickets: jobs.map((j) =>
        [JOB_KIND[j.kind], j.status.replace(/_/g, ' '), teamLabel(data.people.get(j.handed_to_id)?.name ?? j.handed_to_id), j.status === 'cancelled' ? null : `due ${clockTime(j.due_at)}`, j.title]
          .filter(Boolean)
          .join(' · '),
      ),
    },
    fullTimeline,
  )

  /** Call guest: the call starts in Live assist, yours. */
  async function callGuest() {
    setBusy(true)
    setError(null)
    const answer = await callsApi.dial(c.id)
    setBusy(false)
    if (answer.ok) void navigate(`/admin/assist/${answer.value.call.id}`)
    else setError(answer.error)
  }

  /** The agent's draft rewritten: shorter, warmer, or in the guest's language. Null when it could not (the error shows). */
  async function changeDraft(text: string, how: DraftChange): Promise<string | null> {
    setError(null)
    if (how === 'translate') {
      if (!language) return null
      const answer = await languageApi.translate([text], language)
      if (answer.ok) return answer.value.translations[0]?.text ?? null
      setError(answer.error)
      return null
    }
    const answer = await languageApi.rewrite(text, how)
    if (answer.ok) return answer.value.text
    setError(answer.error)
    return null
  }

  /** Sends one event; true when casework did it, false when it refused or the send failed. */
  async function run(event: EventToSend): Promise<boolean> {
    setBusy(true)
    setError(null)
    try {
      const outcome = await send(event)
      // Casework turned it down (e.g. someone else just changed the case): nothing changed.
      const refused = (outcome as { refused?: { reason: string } }).refused
      if (refused) setError(refused.reason)
      return !refused
    } catch (e) {
      setError(e instanceof ApiError ? ERRORS[e.reason] : 'Something went wrong. Try again.')
      return false
    } finally {
      setBusy(false)
    }
  }

  async function handleHandBack() {
    if (await run({ type: 'staff.handedBack', caseId: c.id })) {
      notify({
        message: `Handed ${c.id} back to the agent.`,
        undoLabel: 'Undo',
        onUndo: () => {
          setToast(null)
          void run({ type: 'staff.tookOver', caseId: c.id })
        },
      })
    }
  }

  const sidePanel = (
    <aside aria-label="Case details" className="adm-case-side">
      <div className="adm-side-tabs">
        <SegmentedToggle<SideTab>
          label="Case panel"
          size="sm"
          value={sideTab}
          onChange={setSideTab}
          options={[
            { value: 'summary', label: 'AI summary' },
            { value: 'details', label: jobs.length > 0 ? `Details · ${jobs.length}` : 'Details' },
          ]}
        />
      </div>

      {sideTab === 'summary' ? (
        <div className="adm-side-body">
          <CaseBrief input={brief} onReady={(b) => setBriefSummary(b.summary)} />
          {signIn && (
            <Attn className="adm-stack-8" style={{ padding: 16, margin: '0 16px 16px' }} aria-label="Couldn’t sign in">
              <Mono size="sm" className="muted">
                Couldn’t sign in
              </Mono>
              <Text size="sm">{signIn.summary}.</Text>
              {signIn.why && (
                <Text size="sm" tone="sec">
                  {signIn.why}
                </Text>
              )}
              <Text size="sm" tone="sec">
                Gave: last name {signIn.lastName ?? '(none)'} · booking code {signIn.bookingCode ?? '(none)'}
                {signIn.contact ? ` · reach them at ${signIn.contact}` : ''}
              </Text>
            </Attn>
          )}
        </div>
      ) : (
        <div className="adm-side-body">
          <CaseJobs
            jobs={jobs}
            people={data.people}
            teams={data.teams}
            stay={stay}
            places={data.places}
            now={data.now}
            canOpenJob={actions.openJob}
            busy={busy}
            onOpenJob={(job) => run({ type: 'job.opened', caseIds: [c.id], job })}
          />
          {(stay || guestLine) && (
            <section className="adm-side-section adm-stack-12" aria-label="Reservation and guest visibility">
              {stay && (
                <>
                  <div className="adm-between">
                    <span className="adm-section-eyebrow">Stay</span>
                    <Mono size="sm" className="muted">
                      {stay.bookingCode}
                    </Mono>
                  </div>
                  <Display size={20} as="span" style={{ fontSize: 15, fontWeight: 600 }}>
                    {stay.unitName}
                  </Display>
                  <dl className="adm-stay-grid">
                    <div>
                      <dt>Guest</dt>
                      <dd>{stay.guestName}</dd>
                    </div>
                    <div>
                      <dt>Channel</dt>
                      <dd>{stay.channel}</dd>
                    </div>
                    <div>
                      <dt>Dates</dt>
                      <dd>
                        {stay.arrival} → {stay.departure}
                      </dd>
                    </div>
                  </dl>
                </>
              )}
              {guestLine && (
                <div className="adm-guest-sees">
                  <Icon name="eye" size={14} />
                  <Text size="xs" tone="sec">
                    <b style={{ color: 'var(--text-default)', fontWeight: 500 }}>Guest sees:</b> “{guestLine}”
                  </Text>
                </div>
              )}
            </section>
          )}
          <CaseWorkflow caseId={c.id} />
          {c.rule_id && <CaseRule ruleId={c.rule_id} />}
        </div>
      )}
    </aside>
  )

  return (
    <>
      <CaseView
        headerStart={headerStart}
        side={sidePanel}
        priorCases={priorCases}
        handoverFallback={briefSummary}
        c={c}
        stay={stay}
        holderName={c.taken_over_by_id ? data.people.get(c.taken_over_by_id)?.name ?? null : null}
        myName={data.me.name}
        actions={actions}
        timeline={timeline}
        draft={draft}
        guestLanguage={language}
        translations={translations}
        busy={busy}
        error={error}
        onTakeOver={() => void run({ type: 'staff.tookOver', caseId: c.id })}
        onHandBack={() => void handleHandBack()}
        onSendDraft={(draftId, edited) => void run({ type: 'draft.sent', caseId: c.id, draftId, ...(edited ? { edited } : {}) })}
        onDismissDraft={(draftId) => void run({ type: 'draft.dismissed', caseId: c.id, draftId })}
        onReply={(text) => void run({ type: 'staff.said', caseId: c.id, text })}
        onCallGuest={() => void callGuest()}
        onChangeDraft={changeDraft}
        onResolve={(reason) => run({ type: 'staff.resolved', caseId: c.id, reason })}
      />
      {toast && (
        <div className="adm-toast" role="status" aria-live="polite">
          <Text size="sm">{toast.message}</Text>
          {toast.onUndo && (
            <Button size="sm" variant="ghost" onClick={toast.onUndo}>
              {toast.undoLabel ?? 'Undo'}
            </Button>
          )}
        </div>
      )}
    </>
  )
}

/** Progressive disclosure for the Playbook rule linked to the open case. */
function CaseRule({ ruleId }: { ruleId: string }) {
  const rules = useLive('rules', { filter: { id: ruleId }, enabled: Boolean(ruleId) })
  const rule = rules.rows[0]
  if (!rule) return null
  return (
    <details className="adm-side-section adm-rule-disclosure">
      <summary className="adm-disclosure-summary">
        <span className="adm-row-8" style={{ minWidth: 0 }}>
          <Icon name="playbook" size={14} />
          <Text size="sm" className="adm-ellipsis">
            Playbook rule: <b style={{ fontWeight: 600 }}>{rule.title}</b>
          </Text>
        </span>
        <Icon name="chevron" size={14} />
      </summary>
      <div className="adm-rule-disclosure-body adm-stack-8">
        <Text size="xs" tone="sec">
          <b style={{ color: 'var(--text-default)' }}>Applies when:</b> {rule.applies_when}
        </Text>
        {rule.tell_guest && (
          <Text size="xs" tone="sec">
            <b style={{ color: 'var(--text-default)' }}>Tell guest:</b> {rule.tell_guest}
          </Text>
        )}
        {rule.hand_to_person && (
          <Text size="xs" tone="sec">
            <b style={{ color: 'var(--text-default)' }}>Hand to person:</b> {rule.hand_to_person}
          </Text>
        )}
      </div>
    </details>
  )
}

/**
 * The guest's messages in English, by timeline key, when she writes another
 * language (Admin-Ticket: "translated"). Each message is asked for once: a new
 * message translates only itself. A message the model could not translate
 * shows as she wrote it.
 */
function useTranslations(messages: readonly MessageRow[], language: string | null): ReadonlyMap<string, string> {
  const [english, setEnglish] = useState<ReadonlyMap<string, string>>(new Map())
  // Messages already asked for (translated or not), so none is sent to the model twice.
  const asked = useRef(new Set<string>())
  const candidates = messagesToTranslate(messages, language)
  const key = candidates.map((m) => m.id).join(',')
  useEffect(() => {
    const wanted = candidates.filter((m) => !asked.current.has(m.id))
    if (!wanted.length) return
    for (const m of wanted) asked.current.add(m.id)
    void languageApi.translate(wanted.map((m) => m.body), 'en').then((answer) => {
      if (!answer.ok) {
        // Asked again when the next message comes.
        for (const m of wanted) asked.current.delete(m.id)
        return
      }
      const byId = translatedById(wanted, answer.value.translations)
      if (byId.size) setEnglish((before) => new Map([...before, ...[...byId].map(([id, text]) => [`m-${id}`, text] as const)]))
    })
    // `key` names exactly the messages in `candidates`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return english
}
