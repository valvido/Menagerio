// The night phone (package 16): from 23:00 to 07:00 one colleague of Guest
// Communication (Marek in the demo) takes the guests' calls.
//
//   a guest's call rings at night ──▶ routed to the night phone, who gets an SMS
//   the call screen: what the locks did, what the agent warns about, the steps to do now
//   send the key box code (chat + SMS, the "backup key must go back" job), call the colleague on call
//   06:50 the agent drafts the handover; the night colleague edits it and hands it to the day shift
//   the day team confirms it owns each case
//
// The call itself is Live assist's (src/server/calls): answering, talking,
// ending. This module wraps its handle to route calls at night, and adds what
// only the night does.
import type { Actor, CaseEvent, CaseOutcome, Refusal } from '../../domain/events/index.ts'
import { berlinTime, isNight, nightPhoneOf } from '../../domain/night/index.ts'
import { mayTalkToGuests, adminDeskOf } from '../../domain/teams/index.ts'
import { addToTimeline, type Casework } from '../casework/index.ts'
import type { Clock } from '../clock/index.ts'
import { smsSafe, toE164 } from '../dispatch/index.ts'
import { loadStayDoors } from '../doors/index.ts'
import type { Pg, Tx } from '../postgres/index.ts'
import { briefOf, whereShort, type NightBrief } from './internal/brief.ts'
import { confirmOwner, handOver, handoverOf, type Handover, type HandOverInput } from './internal/handover.ts'

export type { NightBrief, Happened } from './internal/brief.ts'
export type { Handover, HandoverLine, HandOverInput } from './internal/handover.ts'

type Colleague = Extract<Actor, { kind: 'colleague' }>
export type NightResult<T = object> = ({ ok: true } & T) | { ok: false; refusal: Refusal }

export type Night = {
  /** casework.handle with night routing: a call that starts ringing at night goes to the night phone, who gets an SMS. */
  handle(event: CaseEvent): Promise<CaseOutcome>
  /** What the night call screen shows for a call; null when there is no such call. */
  brief(callId: string): Promise<NightBrief | null>
  /**
   * Sends the guest the key box code in the chat and by SMS, and opens "backup
   * key must go back" for Property Management. Only Guest Communication, only
   * for a stay that has a backup key, once per case.
   */
  sendKeyBox(by: Colleague, caseId: string): Promise<NightResult<{ sms: boolean }>>
  /** The colleague called someone (Property Management on call, building management): it goes on the case and in the night log. */
  called(by: Colleague, caseId: string, personId: string): Promise<NightResult>
  /** The handover of the current night: as handed, or the agent's draft. */
  handover(): Promise<Handover>
  /** Hands the night, as edited, to the day shift. Once per night. */
  handOver(by: Colleague, input: HandOverInput): Promise<NightResult<{ id: string }>>
  /** A colleague of the day team owns a case from the handover. */
  confirm(by: Colleague, handoverId: string, caseId: string): Promise<NightResult>
}

const refused = (code: Refusal['code'], reason: string) => ({ ok: false as const, refusal: { code, reason } })

/** Only Guest Communication talks to guests and holds the night phone. */
async function guestCommunication(tx: Tx, by: Colleague) {
  const [team] = await tx<{ name: string }[]>`select name from people where id = ${by.teamId} and type = 'Team'`
  return mayTalkToGuests(adminDeskOf(team?.name))
}

const GUEST_COMM_MEMBERS = (tx: Tx) =>
  tx<{ id: string; name: string; availability: string; phone: string | null }[]>`
    select id, name, coalesce(doc -> 'attributes' ->> 'availability', '') as availability,
           (select c ->> 'value' from jsonb_array_elements(doc -> 'contacts') c where c ->> 'type' = 'phone' limit 1) as phone
    from people where parent_id = (select id from people where type = 'Team' and name like 'guest_comm%' order by name limit 1)
      and type = 'Employee' and status = 'active' order by name`

/** `casework` is Live assist's (calls.handle): the night routes the calls it rings. */
export function createNight(deps: { pg: Pg; casework: Pick<Casework, 'handle'>; clock: Clock }): Night {
  const { pg, casework, clock } = deps

  /** A call that rang at night for this reservation and is not routed yet goes to the night phone, who gets an SMS. */
  async function route(reservationId: string) {
    await pg.transaction(async (tx) => {
      const [call] = await tx<{ id: string; rang_at: Date; guest: string; unit: string }[]>`
        select c.id::text, c.rang_at, r.guest_full_name as guest, u.name as unit from calls c
        join reservations r on r.resource_id = c.reservation_resource_id join units u on u.resource_id = r.unit_resource_id
        where c.reservation_resource_id = ${reservationId} and c.status = 'ringing' and c.routed_to_id is null
        order by c.rang_at desc limit 1 for update of c`
      if (!call || !isNight(call.rang_at)) return
      const nightPhone = nightPhoneOf(await GUEST_COMM_MEMBERS(tx)) as { id: string; name: string; phone: string | null } | null
      if (!nightPhone) return
      await tx`update calls set routed_to_id = ${nightPhone.id} where id = ${call.id}`
      const to = nightPhone.phone ? toE164(nightPhone.phone) : null
      if (to) {
        await tx`
          insert into notifications (channel, to_address, to_person_id, body, dedupe_key)
          values ('sms', ${to}, ${nightPhone.id}, ${smsSafe(`Erio: ${call.guest} (${call.unit}) is calling the guest line. Answer on the night phone.`)}, ${`call:${call.id}:night_phone`})
          on conflict (dedupe_key) do nothing`
      }
    })
  }

  return {
    async handle(event) {
      const outcome = await casework.handle(event)
      if (event.type === 'guest.said' && event.channel === 'voice' && !outcome.refused) await route(event.reservationId)
      return outcome
    },

    brief: (callId) => pg.transaction((tx) => briefOf(tx, callId, clock.now())),

    async sendKeyBox(by, caseId) {
      const now = clock.now()
      const prepared = await pg.transaction(async (tx) => {
        if (!(await guestCommunication(tx, by))) return refused('not_allowed', 'only Guest Communication talks to the guest')
        const [kase] = await tx<{ reservation: string | null; status: string; phone: string | null }[]>`
          select c.reservation_resource_id as reservation, c.status::text, r.doc -> 'guest' ->> 'phone' as phone
          from cases c left join reservations r on r.resource_id = c.reservation_resource_id where c.id = ${caseId}`
        if (!kase?.reservation) return refused('not_found', `no guest case ${caseId}`)
        if (kase.status === 'resolved') return refused('conflict', 'the case is resolved')
        const stay = await loadStayDoors(tx, kase.reservation)
        if (!stay?.backup?.code) return refused('conflict', 'this stay has no backup key, or no key box code is written down')
        // The same "when" as the doors rules: only a current stay, from check-in until check-out.
        if (!stay.current || now < stay.checkInAt || now > stay.checkOutAt) return refused('not_allowed', 'the key box code goes only to a guest during their stay')
        const [team] = await tx<{ id: string }[]>`
          select id from people where type = 'Team' and name = ${stay.city === 'Vienna' ? 'property_management_at' : 'property_management_de'}`
        const [open] = await tx<{ id: string }[]>`
          select j.id from case_jobs cj join jobs j on j.id = cj.job_id
          where cj.case_id = ${caseId} and j.title like 'Backup key must go back%' and j.status not in ('done', 'cancelled') limit 1`
        return { ok: true as const, stay, backup: { where: whereShort(stay.backup.where), code: stay.backup.code }, phone: kase.phone, teamId: team?.id ?? null, jobOpen: Boolean(open) }
      })
      if (!prepared.ok) return prepared
      const { stay, backup } = prepared
      const first = stay.guestName.split(/\s+/)[0]
      const where = backup.where.charAt(0).toUpperCase() + backup.where.slice(1)
      const said = await casework.handle({
        id: `night-key-box:${caseId}`,
        at: now.toISOString(),
        actor: by,
        type: 'staff.said',
        caseId,
        text: `${first}, please use the backup key. ${where}. The code of the key box is ${backup.code}. Take the key, open the door, and keep the key in the apartment: our team collects it. We sent the code by SMS too.`,
      })
      if (said.refused) return { ok: false, refusal: said.refused }
      if (!prepared.jobOpen && prepared.teamId) {
        const opened = await casework.handle({
          id: `night-key-box-job:${caseId}`,
          at: now.toISOString(),
          actor: by,
          type: 'job.opened',
          caseIds: [caseId],
          job: {
            kind: 'check',
            title: `Backup key must go back · ${stay.unitName}`,
            details: `${stay.guestName} got the key box code from the night phone at ${berlinTime(now)} because the apartment lock did not answer. The job stays open until the key is back in the box; the cleaning partner checks it at the next cleaning.`,
            target: { scope: 'unit', unitId: stay.unitId },
            handedToId: prepared.teamId,
            urgency: 'low',
          },
        })
        if (opened.refused) return { ok: false, refusal: opened.refused }
      }
      const to = prepared.phone ? toE164(prepared.phone) : null
      await pg.transaction(async (tx) => {
        if (to) {
          await tx`
            insert into notifications (channel, to_address, case_id, body, dedupe_key)
            values ('sms', ${to}, ${caseId}, ${smsSafe(`Arbio: backup key box - ${backup.where}. Code ${backup.code}. Keep the key in the apartment.`)}, ${`case:${caseId}:key_box_guest_sms`})
            on conflict (dedupe_key) do nothing`
        }
        const [given] = await tx`select 1 from events where case_id = ${caseId} and kind = 'backup_key_given' limit 1`
        if (!given) {
          await addToTimeline(
            tx,
            { caseId, kind: 'backup_key_given', actor: { kind: 'colleague', personId: by.personId }, visibility: 'internal', summary: `Sent the key box code in the chat${to ? ' and by SMS' : ''} from the night phone`, data: { door: 'apartment_door', sms: Boolean(to) } },
            now,
          )
          await addToTimeline(tx, { caseId, kind: 'backup_key_given', actor: { kind: 'colleague', personId: by.personId }, visibility: 'guest', guestLine: 'We gave you the code of the backup key box.' }, now)
        }
      })
      return { ok: true, sms: Boolean(to) }
    },

    called: (by, caseId, personId) =>
      pg.transaction(async (tx) => {
        if (!(await guestCommunication(tx, by))) return refused('not_allowed', 'only Guest Communication holds the night phone')
        const [kase] = await tx`select 1 from cases where id = ${caseId}`
        if (!kase) return refused('not_found', `no case ${caseId}`)
        const [whom] = await tx<{ name: string; team: string | null }[]>`
          select p.name, t.name as team from people p left join people t on t.id = p.parent_id where p.id = ${personId}`
        if (!whom) return refused('not_found', `no colleague ${personId}`)
        const buildingManagement = /hausverwaltung|building management/i.test(`${whom.name} ${whom.team ?? ''}`)
        await addToTimeline(
          tx,
          { caseId, kind: 'colleague_called', actor: { kind: 'colleague', personId: by.personId }, visibility: 'internal', summary: `Called ${whom.name}`, data: { personId, buildingManagement } },
          clock.now(),
        )
        return { ok: true as const }
      }),

    handover: () => pg.transaction((tx) => handoverOf(tx, clock.now())),

    handOver: (by, input) =>
      pg.transaction(async (tx) => {
        if (!(await guestCommunication(tx, by))) return refused('not_allowed', 'only Guest Communication hands over the night')
        const result = await handOver(tx, by.personId, input, clock.now())
        return result.ok ? result : refused(result.code, result.reason)
      }),

    confirm: (by, handoverId, caseId) =>
      pg.transaction(async (tx) => {
        if (!(await guestCommunication(tx, by))) return refused('not_allowed', 'only Guest Communication owns guest cases')
        const result = await confirmOwner(tx, by.personId, handoverId, caseId, clock.now())
        return result.ok ? { ok: true as const } : refused(result.code, result.reason)
      }),
  }
}
