// Casework's side of dispatch: an urgent job queues a text to the colleague on
// call, in casework's own transaction, so the alert exists exactly when the
// job does. The worker sends it after the commit.
import type { Tx } from '../../postgres/index.ts'
import { addressOf, officeClosed, onCallOf, type Member } from './on-call.ts'

export type QueuedAlert =
  | { queued: true; notificationId: string; channel: 'sms' | 'email'; to: string; personId: string }
  | { queued: false; reason: 'no_job' | 'not_urgent' | 'office_open' | 'nobody_on_call' | 'no_address' | 'already_queued' }

const berlinTime = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }).format(d)

/** Plain ASCII (accents dropped, anything else removed), so the SMS stays in GSM-7 and one 160-character part. */
export function smsSafe(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[^ -~]/g, '')
    .replace(/[[\]{}\\^~|`]/g, '') // GSM-7 extension characters count twice
    .replace(/\s+/g, ' ')
    .trim()
}

const shorten = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 3).trimEnd()}...`)

/**
 * The text for an urgent job, at most ALERT_MAX characters of plain ASCII so
 * that it is one SMS part even with the DEMO_SMS_TO prefix. Names the job, the
 * place and the due time, never the guest.
 */
export function alertText(job: { id: string; title: string; place: string | null; dueAt: Date }): string {
  const place = job.place ? ` - ${shorten(smsSafe(job.place), 30)}` : ''
  const fixed = `Menagerio: URGENT ${job.id} ${place} - due ${berlinTime(job.dueAt)}. Open the management app.`
  const title = shorten(smsSafe(job.title), ALERT_MAX - fixed.length)
  return `Menagerio: URGENT ${job.id} ${title}${place} - due ${berlinTime(job.dueAt)}. Open the management app.`
}

/** Leaves room for the "(for +4917012345678) " prefix within one 160-character SMS. */
export const ALERT_MAX = 135

/**
 * Queues the on-call alert for an urgent job, while Property Management's
 * office is closed (nights and weekends), to the colleague on call in the team
 * the job is handed to: SMS when they have a phone, else email. Once per job
 * (dedupe_key job:<id>:urgent_on_call, shared with the door tools' alert), so a retried event or a second call queues nothing.
 * `at` is the event's time. `dedupeKey` replaces the default key, e.g. so a
 * job handed to another team alerts that team's colleague on call too.
 * Answers what it queued, or why nothing.
 */
export async function queueUrgentJobAlert(tx: Tx, jobId: string, at: Date, dedupeKey?: string): Promise<QueuedAlert> {
  const [job] = await tx<{ id: string; title: string; urgency: string; handed_to_id: string; due_at: Date; place: string | null }[]>`
    select j.id, j.title, j.urgency::text, j.handed_to_id, j.due_at,
           coalesce(u.name, ru.name, p.doc -> 'profile' ->> 'name', p.id_reference) as place
    from jobs j
    left join units u on u.resource_id = j.unit_resource_id
    left join reservations r on r.resource_id = j.reservation_resource_id
    left join units ru on ru.resource_id = r.unit_resource_id
    left join properties p on p.resource_id = j.property_resource_id
    where j.id = ${jobId}`
  if (!job) return { queued: false, reason: 'no_job' }
  if (job.urgency !== 'urgent') return { queued: false, reason: 'not_urgent' }
  if (!officeClosed(at)) return { queued: false, reason: 'office_open' }

  const members = await tx<Member[]>`
    select id, name, coalesce(doc ->> 'description', '') as description,
           coalesce(doc -> 'attributes' ->> 'availability', '') as availability,
           coalesce(doc -> 'contacts', '[]'::jsonb) as contacts
    from people where parent_id = ${job.handed_to_id} and type = 'Employee' and status = 'active' order by name`
  const person = onCallOf(members)
  if (!person) return { queued: false, reason: 'nobody_on_call' }
  const address = addressOf(person)
  if (!address) return { queued: false, reason: 'no_address' }

  const [row] = await tx<{ id: string }[]>`
    insert into notifications (channel, to_address, to_person_id, job_id, subject, body, dedupe_key)
    values (${address.channel}, ${address.to}, ${person.id}, ${job.id},
            ${address.channel === 'email' ? `Urgent job ${job.id}` : null},
            ${alertText({ id: job.id, title: job.title, place: job.place, dueAt: job.due_at })},
            ${dedupeKey ?? `job:${job.id}:urgent_on_call`})
    on conflict (dedupe_key) do nothing
    returning id::text`
  if (!row) return { queued: false, reason: 'already_queued' }
  return { queued: true, notificationId: row.id, channel: address.channel, to: address.to, personId: person.id }
}
