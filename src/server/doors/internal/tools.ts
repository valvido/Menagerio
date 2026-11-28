// The agent's door tools: open a door remotely, give the backup key, and
// change a dying lock's batteries before the guest arrives. Each checks the
// doors rules in code before it acts, and records what it did on the case.
import { z } from 'zod'
import { actorKey } from '../../../domain/events/index.ts'
import { berlinDate } from '../../../domain/time/index.ts'
import {
  addToTimeline,
  ensureCase,
  handCaseToPerson,
  note,
  openJobAsAgent,
  sayToGuest,
  teamFor,
  tool,
  type ActorRow,
  type StepResult,
  type Tool,
  type ToolCtx,
} from '../../casework/index.ts'
import type { Locks } from '../../locks/index.ts'
import type { Tx } from '../../postgres/index.ts'
import { lockLine, waitLine, type DoorLocks, type LockReport } from './live.ts'
import {
  backupKeyChecks,
  decideBackupKey,
  decideUnlock,
  nightPhoneColleague,
  onCallColleague,
  REMOTE_OPENINGS_PER_STAY,
  ruleCheckLine,
  smsNumber,
  unlockChecks,
  type DoorName,
  type DoorRefusal,
  type RuleCheck,
} from './rules.ts'
import { colleaguesOf, guestCommunicationTeam, loadStayDoors, openingsThisStay, type StayDoors } from './stay-doors.ts'

const AGENT: ActorRow = { kind: 'agent' }
const DAY_MS = 24 * 3_600_000

const DOOR_LABEL: Record<DoorName, string> = { gate: 'courtyard gate', house_door: 'house door', apartment_door: 'apartment door' }

const REFUSAL_TEXT: Record<DoorRefusal, string> = {
  not_the_guest: 'the request did not come from the signed-in guest of this stay',
  not_current: 'the reservation is not current',
  before_check_in: 'it is before check-in time',
  after_check_out: 'it is after check-out time',
  not_this_stays_door: 'this door is not on the stay\'s check-in steps or does not open remotely',
  limit_reached: 'the agent already opened doors remotely as often as one stay allows',
  door_not_tried: 'the door\'s lock still answers',
  no_backup: 'there is no backup key, or no key box code is written down',
}

const hhmm = (at: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }).format(at)

/** The case for a guest who cannot get in: their open case, or a new urgent one. */
const gettingInCase = (ctx: ToolCtx) => ensureCase(ctx, { title: 'Cannot get in', guestTitle: 'Getting in', urgency: 'urgent' })

/** The stay of the guest who wrote, when a guest's message woke the agent. */
async function guestStay(ctx: ToolCtx, call: string): Promise<StayDoors | null> {
  const { session } = ctx
  if (session.trigger.kind !== 'guest_message' || !session.stay) {
    await note(ctx, 'agent_tool_refused', `Refused ${call}: only when a guest asks`, { call })
    return null
  }
  return loadStayDoors(ctx.tx, session.stay.reservationId)
}

/** Queues an SMS for the dispatch worker (package 9); the same alert twice is one SMS. */
async function queueSms(tx: Tx, input: { to: { id: string; phone: string | null }; body: string; dedupeKey: string; caseId?: string; jobId?: string }) {
  const number = smsNumber(input.to.phone)
  if (!number) return
  await tx`
    insert into notifications (channel, to_address, to_person_id, case_id, job_id, body, dedupe_key)
    values ('sms', ${number}, ${input.to.id}, ${input.caseId ?? null}, ${input.jobId ?? null}, ${input.body}, ${input.dedupeKey})
    on conflict (dedupe_key) do nothing`
}

/** Decisions in which the guest was already told that a person has the door. */
const toldToWait = new WeakSet<object>()

/**
 * While the case waits for a person (Needs you) or a colleague holds it, a
 * door tool only suggests what it would do, so nothing physical happens and no
 * guest line claims what the guest never read. A guest still waiting for the
 * colleague is told that a person has it: they are not left in silence.
 */
async function onlySuggest(ctx: ToolCtx, call: string, args: Record<string, unknown>) {
  const { session } = ctx
  if (session.mode !== 'draft' && !session.waitsForPerson) return false
  await note(ctx, 'agent_suggested', `Agent suggests: ${call}`, { call, args })
  if (session.mode === 'reply' && session.trigger.kind === 'guest_message' && !toldToWait.has(session)) {
    toldToWait.add(session)
    await sayToGuest(ctx, 'A colleague from our guest team has your case and will help you with the door in this chat. I cannot open it from here in the meantime.')
  }
  return true
}

/** Decisions in which the backup key was already handled: a giveBackupKey after it changes nothing. */
const keyHandled = new WeakSet<object>()

/** Hands the case to Guest Communication when the agent has no way in left for the guest. */
async function noWayIn(ctx: ToolCtx, stay: StayDoors, why: string) {
  await sayToGuest(ctx, 'I am passing you to a colleague right now, who will get you inside.')
  await handCaseToPerson(ctx, {
    reason: 'rule',
    note: `${stay.guestName} cannot get in: ${why}. Next: Property Management on call, a locksmith, or a move.`,
    draft: `Hi ${stay.guestName.split(/\s+/)[0]}, this is the Arbio guest team. I am getting you inside now.`,
  })
}

/** Escalate to the night phone when the guest has not said they are inside this long after the door opened or they got the key. */
export const INSIDE_WAIT_MS = 3 * 60_000

/** One line in the lock log (supabase/migrations/*_lock_log.sql). */
async function logLock(tx: Tx, row: { lockId: string; reservationId: string; report: Extract<LockReport, 'opened_remotely' | 'remote_failed'>; battery: number | null; at: Date }) {
  await tx`
    insert into lock_log (lock_id, reservation_resource_id, report, battery, occurred_at)
    values (${row.lockId}, ${row.reservationId}, ${row.report}, ${row.battery}, ${row.at})`
}

/**
 * The lock data the agent looked at before it acted, on the case's timeline:
 * each door of the stay, what its lock last reported for this stay, and
 * whether it answers now (package 17, the agent's live view).
 */
async function recordLockData(ctx: ToolCtx, locks: Locks, stay: StayDoors, caseId: string) {
  const log = await ctx.tx<{ lock_id: string; report: LockReport; at: Date }[]>`
    select distinct on (lock_id) lock_id, report, occurred_at as at from lock_log
    where reservation_resource_id = ${stay.reservationId} and lock_id = any(${stay.doors.map((d) => d.lockId).filter((id): id is string => Boolean(id))})
    order by lock_id, occurred_at desc, id desc`
  const doors: DoorLocks = []
  for (const d of stay.doors) {
    const status = d.lockId ? await locks.status(d.lockId) : null
    const last = log.find((l) => l.lock_id === d.lockId)
    doors.push({
      door: d.door,
      lockId: d.lockId,
      kind: status?.kind ?? null,
      reachable: status?.reachable ?? null,
      battery: status?.battery ?? null,
      last: last ? { report: last.report, at: last.at.toISOString() } : null,
    })
  }
  await addToTimeline(ctx.tx, { caseId, kind: 'lock_checked', actor: AGENT, visibility: 'internal', summary: lockLine(doors), data: { doors } }, ctx.stamp())
}

/** The rule check, on the case's timeline: every condition and whether it held. */
async function recordRuleCheck(ctx: ToolCtx, caseId: string, action: 'unlock' | 'backup_key', door: DoorName, checks: RuleCheck[]) {
  const allowed = checks.every((c) => c.ok)
  await addToTimeline(
    ctx.tx,
    { caseId, kind: 'rule_checked', actor: AGENT, visibility: 'internal', summary: ruleCheckLine(action === 'unlock' ? 'Remote unlock' : 'Backup key', checks), data: { action, door, allowed, checks } },
    ctx.stamp(),
  )
}

/**
 * What the agent waits for now, on the case's timeline: the guest to say they
 * are inside, or after INSIDE_WAIT_MS the night phone takes over (timers send
 * time.passed, casework hands the case to a person and texts the night phone).
 */
async function waitForGuestInside(ctx: ToolCtx, caseId: string) {
  const team = await guestCommunicationTeam(ctx.tx)
  const nightPhone = team ? nightPhoneColleague(await colleaguesOf(ctx.tx, team)) : null
  const escalateAt = new Date(ctx.session.now.getTime() + INSIDE_WAIT_MS)
  const escalateTo = nightPhone ? { personId: nightPhone.id, name: nightPhone.name, sms: smsNumber(nightPhone.phone) } : null
  await addToTimeline(
    ctx.tx,
    {
      caseId,
      kind: 'agent_waiting',
      actor: AGENT,
      visibility: 'internal',
      summary: waitLine({ forWhat: 'guest_inside', escalateAfterMs: INSIDE_WAIT_MS, escalateTo: escalateTo?.name ?? null }),
      data: { for: 'guest_inside', escalateAt: escalateAt.toISOString(), escalateTo },
    },
    ctx.stamp(),
  )
}

/** How a remote opening went; the guest was told when it opened or the lock did not answer. */
type Unlocked = { result: 'opened' | 'unreachable' | 'refused'; reason?: DoorRefusal; opened: number; stay: StayDoors; kase: Kase }

/**
 * Tries to open `door` remotely under the doors rules (and a workflow's
 * lower limit on unlocks per stay), records the attempt on the case and tells
 * the guest when it opened or the lock did not answer. A refusal is only recorded.
 */
async function tryUnlock(ctx: ToolCtx, locks: Locks, door: DoorName): Promise<Unlocked | null> {
  const stay = await guestStay(ctx, 'unlockDoor')
  const kase = stay && (await gettingInCase(ctx))
  if (!stay || !kase) return null
  const lockId = stay.doors.find((d) => d.door === door)?.lockId ?? null
  const { opened } = await openingsThisStay(ctx.tx, stay.reservationId)
  const limit = ctx.session.run?.limits.unlocksPerStay ?? REMOTE_OPENINGS_PER_STAY
  const rule = { requester: ctx.event.actor, stay, lockId, openedThisStay: opened, limit, now: ctx.session.now }
  const decision = decideUnlock(rule)
  const label = DOOR_LABEL[door]
  await recordLockData(ctx, locks, stay, kase.id)
  await recordRuleCheck(ctx, kase.id, 'unlock', door, unlockChecks(rule))
  const record = (result: 'opened' | 'unreachable' | 'refused', summary: string, extra: Record<string, unknown> = {}) =>
    addToTimeline(
      ctx.tx,
      { caseId: kase.id, kind: 'door_unlock', actor: AGENT, visibility: 'internal', summary, data: { door, lockId, requestedBy: actorKey(ctx.event.actor), result, ...extra } },
      ctx.stamp(),
    )
  ctx.out.changedCase(kase.id)

  if (!decision.ok) {
    await record('refused', `Did not open the ${label} remotely: ${REFUSAL_TEXT[decision.reason]}`, { reason: decision.reason })
    return { result: 'refused', reason: decision.reason, opened, stay, kase }
  }
  const result = await locks.unlock(lockId!)
  await logLock(ctx.tx, { lockId: lockId!, reservationId: stay.reservationId, report: result.ok ? 'opened_remotely' : 'remote_failed', battery: result.ok ? result.status.battery : null, at: ctx.stamp() })
  if (result.ok) {
    // The lock's own answer is the confirmation: the time it was last seen, opening.
    await record('opened', `Opened the ${label} remotely`, { confirmedAt: result.status.lastSeenAt })
    await addToTimeline(ctx.tx, { caseId: kase.id, kind: 'door_unlock', actor: AGENT, visibility: 'guest', guestLine: `We opened your ${label} remotely.` }, ctx.stamp())
    await sayToGuest(ctx, `I opened the ${label} for you remotely. Please push it open now, and tell me once you are inside.`)
    // A workflow waits with its own step; without one the agent waits itself.
    if (!ctx.session.run) await waitForGuestInside(ctx, kase.id)
    return { result: 'opened', opened, stay, kase }
  }
  await record('unreachable', `Could not open the ${label} remotely: the lock does not answer`)
  await sayToGuest(ctx, `I tried to open the ${label} remotely, but its lock does not answer.`)
  return { result: 'unreachable', opened, stay, kase }
}

const door = z.enum(['gate', 'house_door', 'apartment_door'])

function unlockDoor(locks: Locks) {
  return tool({
    name: 'unlockDoor',
    description:
      'Open a door of the guest\'s stay remotely: the courtyard gate, the house door or the apartment door. Only for the signed-in guest, from check-in until check-out, a few times per stay; the rules are checked in code. The guest is told whether it worked, so do not reply about it yourself. If the lock does not answer, it takes the next step itself: the backup key when the door has one, otherwise a person.',
    parameters: z.object({ door }),
    whileColleagueHolds: 'suggest',
    async run(ctx, { door }) {
      if (await onlySuggest(ctx, 'unlockDoor', { door })) return
      const tried = await tryUnlock(ctx, locks, door)
      if (!tried || tried.result === 'opened') return
      const { stay, kase } = tried
      const label = DOOR_LABEL[door]
      if (tried.result === 'refused') {
        await sayToGuest(ctx, 'I cannot open this door from here. I am passing you to a colleague, who will help you right away.')
        await handCaseToPerson(ctx, {
          reason: 'rule',
          note: `${stay.guestName} cannot get in at the ${label}. Not opened remotely: ${REFUSAL_TEXT[tried.reason!]}. Remote openings this stay: ${tried.opened}.`,
          draft: `Hi ${stay.guestName.split(/\s+/)[0]}, this is the Arbio guest team. I am looking at the ${label} with you now.`,
        })
        return
      }
      // The next step of Arbio's process, right away: the backup key, or a person.
      keyHandled.add(ctx.session)
      if (stay.backup?.door === door) await handOutBackupKey(ctx, locks, stay, kase, 'hand_over')
      else await noWayIn(ctx, stay, `the ${label} lock does not answer and that door has no backup key`)
    },
    // As a workflow step: only the opening; the workflow decides what follows a failure.
    async step(ctx, { door }): Promise<StepResult> {
      if (await onlySuggest(ctx, 'unlockDoor', { door })) return { outcome: 'failed', summary: 'Only suggested: a person has the case' }
      const tried = await tryUnlock(ctx, locks, door)
      if (!tried) return { outcome: 'failed', summary: 'Only when the guest asks' }
      if (tried.result === 'opened') return { outcome: 'worked' }
      return { outcome: 'failed', summary: tried.result === 'refused' ? `Not opened: ${REFUSAL_TEXT[tried.reason!]}` : 'The lock does not answer' }
    },
  })
}

/** "Only if the keypad does not work: a key box is in the bike room … Ask us for the code." → "A key box is in the bike room …" */
const whereForGuest = (where: string) => {
  const line = where.replace(/^only if[^:]*:\s*/i, '').replace(/\s*ask us for the code\.?/i, '').trim()
  return line.charAt(0).toUpperCase() + line.slice(1)
}

/** The open "backup key must go back" jobs of a unit, with the cases each serves. */
async function openBackupKeyJobs(tx: Tx, unitId: string) {
  return tx<{ id: string; case_ids: string[] }[]>`
    select j.id, coalesce(array(select cj.case_id from case_jobs cj where cj.job_id = j.id), '{}') as case_ids
    from jobs j where j.status not in ('done', 'cancelled')
      and exists (select 1 from events e where e.job_id = j.id and e.kind = 'job_opened' and e.data ->> 'backupKeyFor' = ${unitId})
    order by j.created_at`
}

type Kase = NonNullable<Awaited<ReturnType<typeof gettingInCase>>>

/**
 * Gives the guest the key box code, under the backup key rule: only once the
 * door's lock failed. Opens "backup key must go back" once per case and tells
 * the night phone. While a key from another stay is still out, the box may be
 * empty: a person takes over instead.
 */
async function handOutBackupKey(ctx: ToolCtx, locks: Locks, stay: StayDoors, kase: Kase, refused: 'hand_over' | 'report'): Promise<StepResult> {
  const door = stay.backup?.door ?? 'apartment_door'
  const lockId = stay.doors.find((d) => d.door === door)?.lockId ?? null
  const lockReachable = lockId ? ((await locks.status(lockId))?.reachable ?? null) : null
  const { last } = await openingsThisStay(ctx.tx, stay.reservationId)
  const rule = {
    requester: ctx.event.actor,
    stay,
    lastAttempt: last.get(door) ?? null,
    lockReachable,
    hasBackup: Boolean(stay.backup?.code),
    now: ctx.session.now,
  }
  const decision = decideBackupKey(rule)
  ctx.out.changedCase(kase.id)
  // "The lock still answers" is no step the colleague needs to see: nothing was tried.
  if (decision.ok || decision.reason !== 'door_not_tried') await recordRuleCheck(ctx, kase.id, 'backup_key', door, backupKeyChecks(rule))

  if (!decision.ok) {
    // The lock answers (or opened): no key needed, nothing to tell anyone.
    const failed: StepResult = { outcome: 'failed', summary: `Backup key not given: ${REFUSAL_TEXT[decision.reason]}` }
    if (decision.reason === 'door_not_tried') {
      await note(ctx, 'agent_tool_refused', `Backup key not given: ${REFUSAL_TEXT.door_not_tried}`, { call: 'giveBackupKey', reason: decision.reason })
      return failed
    }
    await addToTimeline(ctx.tx, { caseId: kase.id, kind: 'backup_key_refused', actor: AGENT, visibility: 'internal', summary: `Backup key not given: ${REFUSAL_TEXT[decision.reason]}`, data: { reason: decision.reason } }, ctx.stamp())
    if (refused === 'hand_over') await noWayIn(ctx, stay, `the door's lock failed and no backup key was given (${REFUSAL_TEXT[decision.reason]})`)
    return failed
  }

  const open = await openBackupKeyJobs(ctx.tx, stay.unitId)
  const mine = open.find((j) => j.case_ids.includes(kase.id))
  const elsewhere = open.find((j) => !j.case_ids.includes(kase.id))
  if (!mine && elsewhere) {
    await addToTimeline(ctx.tx, { caseId: kase.id, kind: 'backup_key_refused', actor: AGENT, visibility: 'internal', summary: `Backup key not given: it is still out from an earlier stay (${elsewhere.id})`, data: { reason: 'key_out', jobId: elsewhere.id } }, ctx.stamp())
    if (refused === 'hand_over') await noWayIn(ctx, stay, `the door's lock failed and the backup key is still out from an earlier stay (job ${elsewhere.id}), so the key box may be empty`)
    return { outcome: 'failed', summary: `The backup key is still out from an earlier stay (${elsewhere.id})` }
  }

  const backup = stay.backup!
  await sayToGuest(
    ctx,
    `The lock of your ${DOOR_LABEL[door]} has no power, so please use the backup key. ${whereForGuest(backup.where)} The code of the key box is ${backup.code}. Take the key, open the door, and keep the key in the apartment: our team collects it. Tell me once you are inside.`,
  )
  await addToTimeline(
    ctx.tx,
    {
      caseId: kase.id,
      kind: 'backup_key_given',
      actor: AGENT,
      visibility: 'internal',
      summary: `Gave the guest the key box code for the backup key (${whereForGuest(backup.where)})`,
      ...(stay.conflictingCodes.length ? { why: `The knowledge base has another key box code for this unit (${stay.conflictingCodes.join(', ')}); the unit's notes were used.` } : {}),
      data: { door, conflictingCodes: stay.conflictingCodes },
    },
    ctx.stamp(),
  )
  await addToTimeline(ctx.tx, { caseId: kase.id, kind: 'backup_key_given', actor: AGENT, visibility: 'guest', guestLine: 'We gave you the code of the backup key box.' }, ctx.stamp())

  // Asked again ("Which code?"): this case's job is already open, the night phone already told.
  if (mine) return { outcome: 'worked' }
  const jobId = await openJobAsAgent(ctx, {
    draft: {
      kind: 'check',
      title: `Backup key must go back · ${stay.unitName}`,
      details: `${stay.guestName} took the backup key from the key box at ${hhmm(ctx.session.now)} because the ${DOOR_LABEL[door]} lock failed. The job stays open until the key is back in the box; the cleaning partner checks it at the next cleaning.`,
      target: { scope: 'unit', unitId: stay.unitId },
      handedToId: await teamFor(ctx.tx, stay.city, 'property_management'),
      urgency: 'low',
    },
    caseIds: [kase.id],
    guestLine: { caseId: kase.id, text: 'Our local team collects the backup key later.' },
    data: { backupKeyFor: stay.unitId },
  })

  const team = await guestCommunicationTeam(ctx.tx)
  const nightPhone = team ? nightPhoneColleague(await colleaguesOf(ctx.tx, team)) : null
  const body = `${stay.guestName} (${stay.unitName}) could not get in: the ${DOOR_LABEL[door]} lock failed. The agent gave the backup key code at ${hhmm(ctx.session.now)}. Case ${kase.id}, job ${jobId}.`
  await addToTimeline(
    ctx.tx,
    {
      caseId: kase.id,
      kind: 'night_phone_told',
      actor: AGENT,
      visibility: 'internal',
      summary: nightPhone ? `Told the night phone (${nightPhone.name}): backup key given` : 'Backup key given: no night phone found to tell',
      why: body,
    },
    ctx.stamp(),
  )
  if (nightPhone) await queueSms(ctx.tx, { to: nightPhone, body, dedupeKey: `case:${kase.id}:backup_key`, caseId: kase.id, jobId })
  // A workflow waits with its own step; without one the agent waits itself.
  if (!ctx.session.run) await waitForGuestInside(ctx, kase.id)
  return { outcome: 'worked', jobId }
}

function giveBackupKey(locks: Locks) {
  return tool({
    name: 'giveBackupKey',
    description:
      'Give the guest the code of the backup key box and where it is, e.g. when they ask for it again. Only after the door\'s lock failed, never as a first try (unlockDoor already does this when the lock does not answer). Opens a job "backup key must go back" for Property Management and tells the night phone. The guest gets the code and where the box is, so do not reply about it yourself.',
    parameters: z.object({}),
    whileColleagueHolds: 'suggest',
    async run(ctx) {
      if (keyHandled.has(ctx.session)) return
      if (await onlySuggest(ctx, 'giveBackupKey', {})) return
      const stay = await guestStay(ctx, 'giveBackupKey')
      const kase = stay && (await gettingInCase(ctx))
      if (!stay || !kase) return
      keyHandled.add(ctx.session)
      await handOutBackupKey(ctx, locks, stay, kase, 'hand_over')
    },
    async step(ctx): Promise<StepResult> {
      if (await onlySuggest(ctx, 'giveBackupKey', {})) return { outcome: 'failed', summary: 'Only suggested: a person has the case' }
      const stay = await guestStay(ctx, 'giveBackupKey')
      const kase = stay && (await gettingInCase(ctx))
      if (!stay || !kase) return { outcome: 'failed', summary: 'Only when the guest asks' }
      keyHandled.add(ctx.session)
      return handOutBackupKey(ctx, locks, stay, kase, 'report')
    },
  })
}

/** A lock as the doors see it: reachable, and its battery when it has one. */
async function lockOf(ctx: ToolCtx, locks: Locks, which: DoorName) {
  const stay = ctx.session.stay && (await loadStayDoors(ctx.tx, ctx.session.stay.reservationId))
  const lockId = stay?.doors.find((d) => d.door === which)?.lockId ?? null
  return lockId ? locks.status(lockId) : null
}

function checkLock(locks: Locks) {
  const args = z.object({ door, minBatteryPercent: z.number().int().min(0).max(100).optional() })
  const check = async (ctx: ToolCtx, { door: which, minBatteryPercent }: z.infer<typeof args>): Promise<StepResult> => {
    const lock = await lockOf(ctx, locks, which)
    const label = DOOR_LABEL[which]
    const ok = Boolean(lock?.reachable) && (minBatteryPercent === undefined || lock?.battery === null || (lock?.battery ?? 0) >= minBatteryPercent)
    const summary = !lock
      ? `The ${label} has no lock that opens remotely`
      : `${lock.name}: ${lock.reachable ? 'reachable' : 'not reachable'}${lock.battery !== null ? `, battery ${lock.battery}%` : ''}`
    if (ctx.session.kase) {
      await addToTimeline(ctx.tx, { caseId: ctx.session.kase.id, kind: 'lock_checked', actor: AGENT, visibility: 'internal', summary, data: { door: which, lockId: lock?.lockId ?? null, reachable: lock?.reachable ?? false, battery: lock?.battery ?? null } }, ctx.stamp())
    }
    return { outcome: ok ? 'worked' : 'failed', summary }
  }
  return tool({
    name: 'checkLock',
    description: 'Look at the lock of a door of the guest\'s stay: whether it answers and its battery. Nothing opens. The result goes on the case for colleagues.',
    parameters: args,
    whileColleagueHolds: 'run',
    async run(ctx, input) {
      await check(ctx, input)
    },
    step: check,
  })
}

const ON_CALL_LABEL = { night_phone: 'the night phone', property_management_on_call: 'Property Management on call' } as const

function notifyOnCall() {
  const args = z.object({ who: z.enum(['night_phone', 'property_management_on_call']), message: z.string().trim().min(1).max(500) })
  const notify = async (ctx: ToolCtx, { who, message }: z.infer<typeof args>): Promise<StepResult> => {
    const { session } = ctx
    const kase = session.kase
    if (!kase || !session.stay) return { outcome: 'failed', summary: 'No case to tell anyone about' }
    const colleague =
      who === 'night_phone'
        ? await (async () => {
            const team = await guestCommunicationTeam(ctx.tx)
            return team ? nightPhoneColleague(await colleaguesOf(ctx.tx, team)) : null
          })()
        : onCallColleague(await colleaguesOf(ctx.tx, await teamFor(ctx.tx, session.stay.city, 'property_management')), berlinDate(session.now))
    const body = `${session.stay.guestName} (${session.stay.unitName}), case ${kase.id}: ${message}`
    await addToTimeline(
      ctx.tx,
      { caseId: kase.id, kind: 'on_call_told', actor: AGENT, visibility: 'internal', summary: colleague ? `Told ${ON_CALL_LABEL[who]} (${colleague.name})` : `Nobody found on ${ON_CALL_LABEL[who]}`, why: body, data: { who } },
      ctx.stamp(),
    )
    if (!colleague) return { outcome: 'failed', summary: `Nobody found on ${ON_CALL_LABEL[who]}` }
    await queueSms(ctx.tx, { to: colleague, body, dedupeKey: `case:${kase.id}:on_call:${who}:${message.slice(0, 60)}`, caseId: kase.id })
    return { outcome: 'worked', summary: `Told ${colleague.name}` }
  }
  return tool({
    name: 'notifyOnCall',
    description: 'Text whoever is on call about this case: the night phone (Guest Communication) or Property Management on call. message says what happened and what is needed.',
    parameters: args,
    whileColleagueHolds: 'run',
    async run(ctx, input) {
      await notify(ctx, input)
    },
    step: notify,
  })
}

function changeLockBatteries(locks: Locks) {
  return tool({
    name: 'changeLockBatteries',
    description:
      'When a smart lock reports battery critical: open one job for Property Management to change the lock batteries, due before the next guest arrives, on the field route of the colleague on call. Use this instead of openJob for a lock battery. The guest is not told.',
    parameters: z.object({}),
    whileColleagueHolds: 'run',
    async run(ctx) {
      if (await onlySuggest(ctx, 'changeLockBatteries', {})) return
      const { session } = ctx
      const { trigger } = session
      if (trigger.kind !== 'device' || trigger.report !== 'battery_critical' || !session.lockId || !session.stay) {
        return note(ctx, 'agent_tool_refused', 'Refused changeLockBatteries: only when a lock reports battery critical', { call: 'changeLockBatteries' })
      }
      const stay = await loadStayDoors(ctx.tx, session.stay.reservationId)
      if (!stay) return
      const now = session.now
      const lock = await locks.status(session.lockId)
      const battery = lock?.battery ?? trigger.batteryLevel
      const arrivesSoon = stay.arrivalAt > now && stay.arrivalAt.getTime() - now.getTime() <= DAY_MS
      const team = await teamFor(ctx.tx, stay.city, 'property_management')
      const onCall = onCallColleague(await colleaguesOf(ctx.tx, team), berlinDate(now))
      const before = hhmm(stay.arrivalAt)

      const jobId = await openJobAsAgent(ctx, {
        draft: {
          kind: 'repair',
          title: `Change lock batteries (${battery ?? '?'}%) · ${stay.unitName}`,
          details: arrivesSoon
            ? `${lock?.name ?? trigger.lockName} reports battery critical. Guest ${stay.guestName} arrives around ${before}: must be done before ${before}.`
            : `${lock?.name ?? trigger.lockName} reports battery critical while ${stay.guestName} stays in the unit.`,
          target: { scope: 'unit', unitId: stay.unitId },
          handedToId: team,
          urgency: arrivesSoon ? 'urgent' : 'high',
        },
        // The guest's open case, if any: the night phone sees the job there, and the case is done only once it is.
        // A case the guest opens later picks the job up (reservationId).
        caseIds: (
          await ctx.tx<{ id: string }[]>`
            select id from cases where reservation_resource_id = ${stay.reservationId} and status <> 'resolved' order by updated_at desc limit 1`
        ).map((c) => c.id),
        tellGuest: false,
        data: { lockId: session.lockId, reservationId: stay.reservationId },
        alertOnCall: false, // texted below, with the arrival time and to the holder
      })
      // Due when the guest arrives, not "at once": that is the time it must be done by.
      if (arrivesSoon) await ctx.tx`update jobs set due_at = ${stay.arrivalAt} where id = ${jobId}`
      if (!onCall) return
      await ctx.tx`update jobs set held_by_id = ${onCall.id} where id = ${jobId}`
      await addToTimeline(
        ctx.tx,
        { jobId, kind: 'job_handed_over', actor: AGENT, visibility: 'internal', summary: `On ${onCall.name}'s field route: on call`, data: { heldById: onCall.id } },
        ctx.stamp(),
      )
      await queueSms(ctx.tx, {
        to: onCall,
        body: `Urgent: change the lock batteries (${battery ?? '?'}%) in ${stay.unitName}${arrivesSoon ? ` before ${before}, when the guest arrives` : ''}. Job ${jobId}.`,
        dedupeKey: `job:${jobId}:urgent_on_call`,
        jobId,
      })
    },
  })
}

/** The door tools for createCasework({ tools }). */
export function doorTools(deps: { locks: Locks }): Tool[] {
  return [unlockDoor(deps.locks), giveBackupKey(deps.locks), changeLockBatteries(deps.locks), checkLock(deps.locks), notifyOnCall()]
}
