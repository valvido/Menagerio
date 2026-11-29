import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { ApiError, send, type EventToSend } from '../../api'
import { Attn, Avatar, Card, Display, Icon, Mono, Row, SegmentedToggle, Text, TextLink, usePhone } from '../../ui'
import { callsApi } from './callsApi'
import { AgentLiveView } from './AgentLiveView'
import { CaseBrief } from './CaseBrief'
import { CaseJobs } from './CaseJobs'
import { CaseView, type DraftChange } from './CaseView'
import { CaseWorkflow } from './CaseWorkflow'
import { teamLabel } from '../../../domain/teams'
import { useAdmin, useCaseThread, type AdminData } from './data'
import { agentSteps } from './logic/agentLive'
import { briefInput } from './logic/brief'
import { caseActions } from './logic/caseActions'
import { casesForDesk, casesInProgress, needsYouQueue, type CaseRow } from './logic/cases'
import { signInTrouble } from './logic/signIn'
import { JOB_KIND } from './logic/labels'
import { ago, clockTime } from './logic/time'
import { guestLanguage, messagesToTranslate, translatedById } from './logic/language'
import { caseTimeline, openDraft, type MessageRow } from './logic/timeline'
import { languageApi } from './languageApi'

type Queue = 'needs' | 'open'

/** Cases (design/screens/Admin-Ticket): the queue on the left, the open case in the middle, its jobs on the right. */
export function CaseScreen() {
  const data = useAdmin()
  const { id } = useParams()
  const mine = casesForDesk(data.me.desk, data.me.teamId, data)
  const needs = needsYouQueue(mine)
  const open = [...needs, ...casesInProgress(mine)]
  const [queue, setQueue] = useState<Queue>(data.me.desk === 'guest_communication' ? 'needs' : 'open')
  const current = data.cases.find((c) => c.id === id)
  // On a phone: the queue, or the open case with a way back to it, never both.
  const phone = usePhone()
  const showQueue = !phone || id === undefined

  return (
    <div className="adm-case-screen">
      {showQueue && (
        <section aria-label="Queue" className="adm-queue">
          <Display size={24} as="h2">
            {queue === 'needs' ? 'Needs you' : 'Open cases'}
          </Display>
          <SegmentedToggle<Queue>
            label="Which cases"
            size="sm"
            value={queue}
            onChange={setQueue}
            options={[
              { value: 'needs', label: `Needs you ${needs.length}` },
              { value: 'open', label: `All open ${open.length}` },
            ]}
          />
          <QueueList cases={queue === 'needs' ? needs : open} current={id} data={data} />
        </section>
      )}
      {phone && id !== undefined && <BackTo to="/admin/cases" label="Cases" />}

      {id === undefined ? (
        phone ? null : (
          <div className="adm-conversation adm-empty">
            <Text tone="sec">Pick a case from the queue.</Text>
          </div>
        )
      ) : current ? (
        <OpenCase key={current.id} c={current} data={data} />
      ) : (
        <div className="adm-conversation adm-empty">
          <Text tone="sec">{data.loading ? 'Loading the case…' : `There is no case ${id}.`}</Text>
        </div>
      )}
    </div>
  )
}

function QueueList({ cases, current, data }: { cases: CaseRow[]; current: string | undefined; data: AdminData }) {
  if (cases.length === 0) return <Text tone="sec">Nothing here.</Text>
  return (
    <nav aria-label="Cases in the queue" className="adm-stack-4">
      {cases.map((c) => {
        const stay = c.reservation_resource_id ? data.stays.get(c.reservation_resource_id) : undefined
        const guest = stay?.guestName ?? 'Unverified contact'
        return (
          <Row key={c.id} to={`/admin/cases/${c.id}`} className="adm-queue-row" aria-current={c.id === current ? 'page' : undefined}>
            <Avatar name={guest} size="sm" />
            <span className="adm-stack-2" style={{ flex: 1, minWidth: 0 }}>
              <span className="adm-between">
                <Text size="sm" style={{ fontWeight: 500 }}>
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

/** One open case: its conversation, timeline and jobs. Conversations opens the same view. */
export function OpenCase({ c, data }: { c: CaseRow; data: AdminData }) {
  const thread = useCaseThread(c)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const actions = caseActions(c, data.me)
  const timeline = useMemo(() => caseTimeline(thread.messages, thread.events), [thread.messages, thread.events])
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
    timeline,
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
  const [params, setParams] = useSearchParams()
  const tab: CaseTab = params.get('view') === 'agent' ? 'agent' : 'conversation'
  const steps = useMemo(
    () =>
      tab === 'agent'
        ? agentSteps({ caseId: c.id, messages: thread.messages, events: thread.events, stay, jobs, teamName: (id) => data.people.get(id)?.name ?? id })
        : [],
    [tab, c.id, thread.messages, thread.events, stay, jobs, data.people],
  )
  const tabs = (
    <CaseTabs
      value={tab}
      onChange={(next) =>
        setParams(
          (p) => {
            if (next === 'agent') p.set('view', 'agent')
            else p.delete('view')
            return p
          },
          { replace: true },
        )
      }
    />
  )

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

  return (
    <>
      {tab === 'agent' ? (
        <AgentLiveView
          c={c}
          stay={stay}
          holderName={c.taken_over_by_id ? data.people.get(c.taken_over_by_id)?.name ?? null : null}
          actions={actions}
          steps={steps}
          conversation={timeline.filter((i) => !i.internal && (i.type === 'event' || !i.draft))}
          onCallGuest={() => void callGuest()}
          busy={busy}
          error={error}
          tabs={tabs}
          onTakeOver={() => void run({ type: 'staff.tookOver', caseId: c.id })}
        />
      ) : (
        <CaseView
          tabs={tabs}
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
          onHandBack={() => void run({ type: 'staff.handedBack', caseId: c.id })}
          onSendDraft={(draftId, edited) => void run({ type: 'draft.sent', caseId: c.id, draftId, ...(edited ? { edited } : {}) })}
          onDismissDraft={(draftId) => void run({ type: 'draft.dismissed', caseId: c.id, draftId })}
          onReply={(text) => void run({ type: 'staff.said', caseId: c.id, text })}
          onCallGuest={() => void callGuest()}
          onChangeDraft={changeDraft}
          onResolve={(reason) => run({ type: 'staff.resolved', caseId: c.id, reason })}
        />
      )}
      <aside aria-label="Case details" className="adm-case-side">
        <CaseBrief input={brief} />
        {signIn && (
          <Attn className="adm-stack-8" style={{ padding: 16 }} aria-label="Couldn’t sign in">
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
        {stay && (
          <Card className="adm-stack-8" style={{ padding: 16 }}>
            <div className="adm-between">
              <Mono size="sm" className="muted">
                Reservation
              </Mono>
              <Mono size="sm">{stay.bookingCode}</Mono>
            </div>
            <Display size={20} as="span">
              {stay.unitName}
            </Display>
            <Text size="sm" tone="sec">
              {stay.guestName} · {stay.arrival} to {stay.departure} · {stay.channel}
            </Text>
          </Card>
        )}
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
        <CaseWorkflow caseId={c.id} />
        {guestLine && (
          <div className="adm-stack-8">
            <Mono size="sm" className="muted">
              Guest sees
            </Mono>
            <Card style={{ padding: '12px 14px', borderRadius: 16 }}>
              <Text size="sm">“{guestLine}”</Text>
            </Card>
          </div>
        )}
      </aside>
    </>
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

type CaseTab = 'conversation' | 'agent'
const TABS: { value: CaseTab; label: string }[] = [
  { value: 'conversation', label: 'Conversation' },
  { value: 'agent', label: 'Agent live' },
]

/** The case page's views: the conversation with its timeline, or the agent's live view (package 17). */
function CaseTabs({ value, onChange }: { value: CaseTab; onChange(tab: CaseTab): void }) {
  return (
    <div className="adm-case-tabs">
      <SegmentedToggle<CaseTab> label="Case view" size="sm" value={value} onChange={onChange} options={TABS} />
    </div>
  )
}
