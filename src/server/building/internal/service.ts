// Sending the emergency email, and the building management's answer.
//
// Sending: claim the draft (status sent, the token's hash) in one short
// transaction, send with nothing locked, and put the draft back if the email
// was not accepted. The token itself is only in the email.
//
// Answering: the first answer with a usable token uses it up in one
// statement, then goes to each case as a partner.reported event through
// casework.handle: the agent tells the guests, and the case shows it.
import {
  answerText,
  checkReply,
  composeEmail,
  emailFactsSchema,
  type BuildingReply,
  type EmailFacts,
  type ReplyStatus,
} from '../../../domain/building/index.ts'
import type { Actor, CaseEvent } from '../../../domain/events/index.ts'
import type { Casework } from '../../casework/index.ts'
import type { Clock } from '../../clock/index.ts'
import { addressOf, onCallOf, type EmailSender, type Member } from '../../dispatch/index.ts'
import type { Pg, Tx } from '../../postgres/index.ts'
import { expiresAt, hashToken, isWellFormed, newReplyToken, tokenState } from './token.ts'

export type Colleague = Extract<Actor, { kind: 'colleague' }>

export type SendResult =
  | { ok: true; sentAt: string; to: string; subject: string; replyUrl: string | null }
  | { ok: false; code: 'not_found' | 'conflict' | 'invalid' | 'unavailable'; reason: string }

/** What the reply form shows: the email's subject and facts, never the cases or the guests. */
export type ReplyForm = { subject: string; place: string; problem: string; flats: string; since: string; sentAt: string; from: string }

export type FormResult = { ok: true; form: ReplyForm } | { ok: false; state: 'unknown' | 'expired' | 'answered' }

export type AnswerResult =
  | { ok: true; told: number }
  | { ok: false; state: 'unknown' | 'expired' | 'answered' }
  | { ok: false; state: 'invalid'; issues: string[] }

export type BuildingDeps = {
  pg: Pg
  email: EmailSender
  /** The fake outbox is in use: the sender may see the reply link (nobody else receives it). */
  showReplyLink: boolean
  casework: Casework
  clock: Clock
}

const SEND_TIMEOUT_MS = 10_000

const withTimeout = <T>(promise: Promise<T>, ms: number) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`send timed out after ${ms / 1000} seconds`)), ms)
    promise.then(resolve, reject).finally(() => clearTimeout(timer))
  })

/** Who signs the email, and who is on call in the sender's team: "Sophie Wendt, +49 …". */
async function signature(tx: Tx, by: Colleague): Promise<{ from: string; onCall: string | null }> {
  const members = await tx<(Member & { team: string })[]>`
    select p.id, p.name, coalesce(p.doc ->> 'description', '') as description,
           coalesce(p.doc -> 'attributes' ->> 'availability', '') as availability,
           coalesce(p.doc -> 'contacts', '[]'::jsonb) as contacts, t.name as team
    from people p join people t on t.id = p.parent_id
    where p.parent_id = ${by.teamId} and p.type = 'Employee' and p.status = 'active' order by p.name`
  const me = members.find((m) => m.id === by.personId)
  const onCall = onCallOf(members)
  const phone = onCall ? addressOf(onCall) : null
  const city = members[0]?.team.endsWith('_at') ? 'Wien' : 'Berlin'
  return {
    from: `${me ? `${me.name}, ` : ''}Arbio Property Management ${city}`,
    onCall: onCall ? `${onCall.name}${phone?.channel === 'sms' ? `, ${phone.to}` : ''}` : null,
  }
}

type EmailRow = {
  id: string
  status: 'draft' | 'sent' | 'answered'
  facts: EmailFacts
  to_name: string
  to_address: string
  case_ids: string[]
  job_id: string | null
}

export function createService(deps: BuildingDeps) {
  const { pg, clock } = deps

  /**
   * Property Management sends the draft, with their edits to the facts.
   * `appUrl` is where the web app runs: the reply link points there.
   */
  async function send(by: Colleague, emailId: string, edits: unknown, appUrl: string): Promise<SendResult> {
    const now = clock.now()
    const { token, hash } = newReplyToken()
    const claimed = await pg.transaction(async (tx) => {
      const [row] = await tx<EmailRow[]>`
        select id::text, status, facts, to_name, to_address, case_ids, job_id from building_emails where id = ${emailId} for update`
      if (!row) return { ok: false as const, code: 'not_found' as const, reason: 'no such email' }
      if (row.status !== 'draft') return { ok: false as const, code: 'conflict' as const, reason: 'the email was sent already' }
      const facts = emailFactsSchema.safeParse(edits === undefined ? row.facts : edits)
      if (!facts.success) return { ok: false as const, code: 'invalid' as const, reason: facts.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') }
      const sign = await signature(tx, by)
      const stored = composeEmail({ facts: facts.data, from: sign.from, onCall: sign.onCall })
      await tx`
        update building_emails set status = 'sent', facts = ${tx.json(facts.data)}, subject = ${stored.subject}, body = ${stored.body},
          token_hash = ${hash}, token_expires_at = ${expiresAt(now)}, sent_at = ${now}, sent_by_id = ${by.personId}
        where id = ${row.id}`
      return { ok: true as const, row, facts: facts.data, sign }
    })
    if (!claimed.ok) return claimed

    const { row, facts, sign } = claimed
    const replyUrl = `${appUrl.replace(/\/+$/, '')}/building/reply/${token}`
    const email = composeEmail({ facts, replyUrl, from: sign.from, onCall: sign.onCall })
    try {
      await withTimeout(deps.email.send({ to: row.to_address, subject: email.subject, body: email.body }), SEND_TIMEOUT_MS)
    } catch (error) {
      // Not sent: the draft is a draft again, and the token in it is gone with its hash.
      await pg.transaction(
        (tx) => tx`
          update building_emails set status = 'draft', subject = null, body = null, token_hash = null, token_expires_at = null, sent_at = null, sent_by_id = null
          where id = ${row.id} and token_hash = ${hash}`,
      )
      return { ok: false, code: 'unavailable', reason: error instanceof Error ? error.message.slice(0, 200) : 'the email was not sent' }
    }

    await pg.transaction(async (tx) => {
      const summary = `Emailed ${row.to_name} (${row.to_address}): ${email.subject}`
      const actor = { kind: 'colleague', personId: by.personId }
      const data = tx.json({ emailId: row.id })
      for (const caseId of row.case_ids) {
        await tx`insert into events (case_id, job_id, kind, summary, actor_kind, actor_person_id, visibility, data, occurred_at)
                 values (${caseId}, ${null}, 'building_email_sent', ${summary}, ${actor.kind}, ${actor.personId}, 'internal', ${data}, ${now})`
      }
      if (row.job_id) {
        await tx`insert into events (case_id, job_id, kind, summary, actor_kind, actor_person_id, visibility, data, occurred_at)
                 values (${null}, ${row.job_id}, 'building_email_sent', ${summary}, ${actor.kind}, ${actor.personId}, 'internal', ${data}, ${now})`
      }
    })
    return { ok: true, sentAt: now.toISOString(), to: row.to_address, subject: email.subject, replyUrl: deps.showReplyLink ? replyUrl : null }
  }

  /** The email a token opens, as the building management reads it on the form. */
  async function form(token: string): Promise<FormResult> {
    if (!isWellFormed(token)) return { ok: false, state: 'unknown' }
    const [row] = await pg.transaction(
      (tx) => tx<(EmailRow & { token_expires_at: Date | null; subject: string; sent_at: Date; body: string })[]>`
        select id::text, status, facts, subject, sent_at, body, token_expires_at from building_emails where token_hash = ${hashToken(token)}`,
    )
    const state = tokenState(row ?? null, clock.now())
    if (state !== 'usable') return { ok: false, state }
    const from = row.body.split('\n').at(-1) ?? 'Arbio'
    return {
      ok: true,
      form: { subject: row.subject, place: row.facts.place, problem: row.facts.problem, flats: row.facts.flats, since: row.facts.since, sentAt: row.sent_at.toISOString(), from },
    }
  }

  /** The building management answers. The token is used up by the first answer. */
  async function answer(token: string, body: unknown): Promise<AnswerResult> {
    if (!isWellFormed(token)) return { ok: false, state: 'unknown' }
    const now = clock.now()
    const checked = checkReply(body, now)
    const hash = hashToken(token)
    if (!checked.ok) {
      // Say why the link does not work before saying what is wrong with the answer.
      const state = await stateOf(hash, now)
      return state === 'usable' ? { ok: false, state: 'invalid', issues: checked.issues } : { ok: false, state }
    }
    const reply = checked.reply
    const [used] = await pg.transaction(
      (tx) => tx<{ id: string; case_ids: string[]; job_id: string | null; to_name: string }[]>`
        update building_emails set status = 'answered', answered_at = ${now}, reply_status = ${reply.status}::building_reply_status,
          reply_back_on = ${reply.backOn}, reply_company = ${reply.company}, reply_name = ${reply.name}, reply_note = ${reply.note}
        where token_hash = ${hash} and status = 'sent' and token_expires_at > ${now}
        returning id::text, case_ids, job_id, to_name`,
    )
    if (!used) {
      const state = await stateOf(hash, now)
      return { ok: false, state: state === 'usable' ? 'answered' : state }
    }
    // The link is used up now: tell every case, even when one of them fails, so one bad case
    // does not keep the answer from the others. Each event id is the email's and the case's, so a
    // later re-send of a case that failed here is handled once.
    let told = 0
    for (const [i, caseId] of used.case_ids.entries()) {
      try {
        const outcome = await deps.casework.handle(answered(used, caseId, i === 0, reply, now))
        if (!outcome.refused) told++
      } catch (error) {
        console.error(`building answer: email ${used.id} could not reach case ${caseId}:`, error instanceof Error ? error.message : error)
      }
    }
    return { ok: true, told }
  }

  async function stateOf(hash: string, now: Date) {
    const [row] = await pg.transaction(
      (tx) => tx<{ status: 'draft' | 'sent' | 'answered'; token_expires_at: Date | null }[]>`
        select status, token_expires_at from building_emails where token_hash = ${hash}`,
    )
    return tokenState(row ?? null, now)
  }

  return { send, form, answer }
}

/**
 * The answer as an event on one case. The id is the email's and the case's,
 * so the same answer reaches a case once. Only the first case's event names
 * the job, so its timeline gets one line, not one per case.
 */
function answered(email: { id: string; job_id: string | null; to_name: string }, caseId: string, withJob: boolean, reply: BuildingReply, now: Date): CaseEvent {
  return {
    id: `building:${email.id}:${caseId}`,
    at: now.toISOString(),
    actor: { kind: 'system', source: 'building' },
    type: 'partner.reported',
    caseId,
    ...(withJob && email.job_id ? { jobId: email.job_id } : {}),
    from: email.to_name,
    channel: 'email',
    text: answerText(reply, now),
  } as CaseEvent
}

export type { ReplyStatus }
