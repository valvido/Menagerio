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
  type Tool,
  type ToolCtx,
} from '../../casework/index.ts'
import type { Locks } from '../../locks/index.ts'
import type { Tx } from '../../postgres/index.ts'
import { decideBackupKey, decideUnlock, nightPhoneColleague, onCallColleague, smsNumber, type DoorName, type DoorRefusal } from './rules.ts'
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

function unlockDoor(locks: Locks) {
  return tool({
    name: 'unlockDoor',
    description:
      'Open a door of the guest\'s stay remotely: the courtyard gate, the house door or the apartment door. Only for the signed-in guest, from check-in until check-out, a few times per stay; the rules are checked in code. The guest is told whether it worked, so do not reply about it yourself. If the lock does not answer, it takes the next step itself: the backup key when the door has one, otherwise a person.',
    parameters: z.object({ door: z.enum(['gate', 'house_door', 'apartment_door']) }),
    whileColleagueHolds: 'suggest',
    async run(ctx, { door }) {
      if (await onlySuggest(ctx, 'unlockDoor', { door })) return
      const stay = await guestStay(ctx, 'unlockDoor')
      const kase = stay && (await gettingInCase(ctx))
      if (!stay || !kase) return
      const lockId = stay.doors.find((d) => d.door === door)?.lockId ?? null
      const { opened } = await openingsThisStay(ctx.tx, stay.reservationId)
      const decision = decideUnlock({ requester: ctx.event.actor, stay, lockId, openedThisStay: opened, now: ctx.session.now })
      const label = DOOR_LABEL[door]
      const record = (result: 'opened' | 'unreachable' | 'refused', summary: string, extra: Record<string, unknown> = {}) =>
        addToTimeline(
          ctx.tx,
          { caseId: kase.id, kind: 'door_unlock', actor: AGENT, visibility: 'internal', summary, data: { door, lockId, requestedBy: actorKey(ctx.event.actor), result, ...extra } },
          ctx.stamp(),
        )
      ctx.out.changedCase(kase.id)

      if (!decision.ok) {
        await record('refused', `Did not open the ${label} remotely: ${REFUSAL_TEXT[decision.reason]}`, { reason: decision.reason })
        await sayToGuest(ctx, 'I cannot open this door from here. I am passing you to a colleague, who will help you right away.')
        await handCaseToPerson(ctx, {
          reason: 'rule',
          note: `${stay.guestName} cannot get in at the ${label}. Not opened remotely: ${REFUSAL_TEXT[decision.reason]}. Remote openings this stay: ${opened}.`,
          draft: `Hi ${stay.guestName.split(/\s+/)[0]}, this is the Arbio guest team. I am looking at the ${label} with you now.`,
        })
        return
      }
      const result = await locks.unlock(lockId!)
      if (result.ok) {
        await record('opened', `Opened the ${label} remotely`)
        await addToTimeline(ctx.tx, { caseId: kase.id, kind: 'door_unlock', actor: AGENT, visibility: 'guest', guestLine: `We opened your ${label} remotely.` }, ctx.stamp())
        await sayToGuest(ctx, `I opened the ${label} for you remotely. Please push it open now, and tell me once you are inside.`)
        return
      }
      await record('unreachable', `Could not open the ${label} remotely: the lock does not answer`)
      await sayToGuest(ctx, `I tried to open the ${label} remotely, but its lock does not answer.`)
      // The next step of Arbio's process, right away: the backup key, or a person.
      keyHandled.add(ctx.session)
      if (stay.backup?.door === door) await handOutBackupKey(ctx, locks, stay, kase)
      else await noWayIn(ctx, stay, `the ${label} lock does not answer and that door has no backup key`)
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
async function handOutBackupKey(ctx: ToolCtx, locks: Locks, stay: StayDoors, kase: Kase) {
  const door = stay.backup?.door ?? 'apartment_door'
  const lockId = stay.doors.find((d) => d.door === door)?.lockId ?? null
  const lockReachable = lockId ? ((await locks.status(lockId))?.reachable ?? null) : null
  const { last } = await openingsThisStay(ctx.tx, stay.reservationId)
  const decision = decideBackupKey({
    requester: ctx.event.actor,
    stay,
    lastAttempt: last.get(door) ?? null,
    lockReachable,
    hasBackup: Boolean(stay.backup?.code),
    now: ctx.session.now,
  })
  ctx.out.changedCase(kase.id)

  if (!decision.ok) {
    // The lock answers (or opened): no key needed, nothing to tell anyone.
    if (decision.reason === 'door_not_tried') {
      return note(ctx, 'agent_tool_refused', `Backup key not given: ${REFUSAL_TEXT.door_not_tried}`, { call: 'giveBackupKey', reason: decision.reason })
    }
    await addToTimeline(ctx.tx, { caseId: kase.id, kind: 'backup_key_refused', actor: AGENT, visibility: 'internal', summary: `Backup key not given: ${REFUSAL_TEXT[decision.reason]}`, data: { reason: decision.reason } }, ctx.stamp())
    return noWayIn(ctx, stay, `the door's lock failed and no backup key was given (${REFUSAL_TEXT[decision.reason]})`)
  }

  const open = await openBackupKeyJobs(ctx.tx, stay.unitId)
  const mine = open.find((j) => j.case_ids.includes(kase.id))
  const elsewhere = open.find((j) => !j.case_ids.includes(kase.id))
  if (!mine && elsewhere) {
    await addToTimeline(ctx.tx, { caseId: kase.id, kind: 'backup_key_refused', actor: AGENT, visibility: 'internal', summary: `Backup key not given: it is still out from an earlier stay (${elsewhere.id})`, data: { reason: 'key_out', jobId: elsewhere.id } }, ctx.stamp())
    return noWayIn(ctx, stay, `the door's lock failed and the backup key is still out from an earlier stay (job ${elsewhere.id}), so the key box may be empty`)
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
  if (mine) return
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
      await handOutBackupKey(ctx, locks, stay, kase)
    },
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
  return [unlockDoor(deps.locks), giveBackupKey(deps.locks), changeLockBatteries(deps.locks)]
}
