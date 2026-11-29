// Calls: a guest on a voice call with a colleague, the agent listening.
//
//   guest talks to the agent by voice ──asks for a person──▶ ringing
//   a colleague answers in Live assist (takes the conversation over) ──▶ live
//   or: a colleague presses Call guest on the case ──▶ live at once, theirs
//   every turn: a line of the call, translated; the words reach the case through casework
//   End call: the summary goes on the case's timeline ──▶ ended
//
// Casework does the case: while the colleague holds the conversation, the
// guest's turns wake the agent in mode draft, and its drafts, suggested jobs
// and notes are the copilot. This module adds what only a call has: who is on
// it, its transcript with translations, and its end.
import type { Actor, CaseEvent, CaseOutcome, Refusal } from '../../../domain/events/index.ts'
import { addToTimeline, type Casework } from '../../casework/index.ts'
import type { Clock } from '../../clock/index.ts'
import type { Language, Translation } from '../../language/index.ts'
import type { Pg, Tx } from '../../postgres/index.ts'
import { randomBytes } from 'node:crypto'

export type CallRow = {
  id: string
  case_id: string
  reservation_resource_id: string
  status: 'ringing' | 'live' | 'ended'
  colleague_id: string | null
  guest_language: string
  rang_at: Date
  answered_at: Date | null
  /** direct: the two browsers talk voice to voice. relayed: transcribed, translated and spoken by the agent. */
  voice_mode: VoiceMode
  /** Where the two browsers meet to connect; set when the call is answered. A secret: never shown to another guest. */
  room: string | null
}

export type VoiceMode = 'direct' | 'relayed'

/**
 * How a call starts: voice to voice when the colleague speaks the guest's
 * language, relayed (translated, in the agent's voice) when not. Colleagues
 * work in English, so that is the language a direct call needs.
 */
export const voiceModeFor = (guestLanguage: string): VoiceMode => (guestLanguage === 'en' ? 'direct' : 'relayed')

/** The guest's side of her live call: where to connect, how, and who she talks to. */
export type GuestLine = { callId: string; room: string; mode: VoiceMode; colleagueName: string }

type Colleague = Extract<Actor, { kind: 'colleague' }>
export type CallResult = { ok: true; call: CallRow } | { ok: false; refusal: Refusal }

const refused = (code: Refusal['code'], reason: string): CallResult => ({ ok: false, refusal: { code, reason } })

export const COLUMNS = 'id::text, case_id, reservation_resource_id, status::text, colleague_id, guest_language, rang_at, answered_at, voice_mode, room'

export type Deps = { pg: Pg; casework: Pick<Casework, 'handle'>; language: Language; clock: Clock }

export function callsCore({ pg, casework, language, clock }: Deps) {
  const read = <T>(fn: (tx: Tx) => Promise<T>) => pg.transaction(fn)

  const callById = (tx: Tx, id: string) =>
    tx.unsafe<CallRow[]>(`select ${COLUMNS} from calls where id = $1`, [id]).then((rows) => rows[0] ?? null)

  /** The reservation's call that is not over, if any. */
  const openCallOf = (tx: Tx, reservationId: string) =>
    tx
      .unsafe<CallRow[]>(`select ${COLUMNS} from calls where reservation_resource_id = $1 and status <> 'ended' order by rang_at desc limit 1`, [reservationId])
      .then((rows) => rows[0] ?? null)

  /** A guest's turn on the call, as she said it. Once per turn id; the English follows (translated). */
  const addGuestLine = (call: CallRow, eventId: string, said: string, at: Date) =>
    read(
      (tx) => tx`
        insert into call_lines (call_id, event_id, speaker, said, at)
        values (${call.id}, ${eventId}, 'guest', ${said}, ${at})
        on conflict (event_id) do nothing`,
    )

  /** The English of a guest's line, for the colleague. The first words in another language set what the colleague's words are translated into. */
  async function translated(call: CallRow, eventId: string, english: Translation) {
    await read(async (tx) => {
      await tx`update call_lines set english = ${english.text} where event_id = ${eventId} and english is null`
      if (english.from !== 'en') await tx`update calls set guest_language = ${english.from} where id = ${call.id} and guest_language = 'en'`
    })
  }

  /** A guest's turn on the call, translated. */
  async function guestLine(call: CallRow, eventId: string, said: string, at: Date) {
    await addGuestLine(call, eventId, said, at)
    await translated(call, eventId, await language.translate(said, 'en'))
  }

  /**
   * After a guest's voice turn: when her case now waits for a person (she
   * asked for one, or the agent handed it over earlier) and nobody took it yet,
   * her call rings for Guest Communication, with these words as its first line.
   */
  async function ringIfAsked(event: Extract<CaseEvent, { type: 'guest.said' }>) {
    const at = new Date(event.at)
    const call = await read(async (tx) => {
      const [kase] = await tx<{ id: string }[]>`
        select id from cases
        where reservation_resource_id = ${event.reservationId} and status = 'needs_you' and taken_over_by_id is null
        order by updated_at desc limit 1`
      if (!kase) return null
      const rows = await tx.unsafe<CallRow[]>(
        `insert into calls (case_id, reservation_resource_id, rang_at) values ($1, $2, $3)
         on conflict (case_id) where status <> 'ended' do nothing returning ${COLUMNS}`,
        [kase.id, event.reservationId, at],
      )
      return rows[0] ?? null
    })
    if (call) await guestLine(call, event.id, event.text, at)
  }

  /**
   * Casework with calls: a guest's voice turn on a call becomes a line of it
   * (translated while casework handles the turn), and a voice turn that asks
   * for a person rings. Everything else passes through as is.
   */
  async function handle(event: CaseEvent): Promise<CaseOutcome> {
    if (event.type !== 'guest.said' || event.channel !== 'voice') return casework.handle(event)
    const call = await read((tx) => openCallOf(tx, event.reservationId))
    if (!call) {
      const outcome = await casework.handle(event)
      if (!outcome.refused) await ringIfAsked(event)
      return outcome
    }
    // The line shows at once; its English arrives while the agent thinks about the turn.
    await addGuestLine(call, event.id, event.text, new Date(event.at))
    const [outcome, english] = await Promise.all([casework.handle(event), language.translate(event.text, 'en')])
    await translated(call, event.id, english)
    return outcome
  }

  /** Sends one event for the colleague; null when casework did it, the refusal when not. */
  async function asColleague(by: Colleague, id: string, body: Record<string, unknown>): Promise<Refusal | null> {
    const event = { id, at: clock.now().toISOString(), actor: by, ...body } as CaseEvent
    return (await casework.handle(event)).refused ?? null
  }

  /**
   * A colleague answers a ringing call: they hold the guest's conversation
   * from now on (staff.tookOver), and the agent drafts for them. The first to
   * answer gets the call; answering a call you already hold changes nothing.
   */
  async function answer(by: Colleague, callId: string): Promise<CallResult> {
    const at = clock.now()
    const claimed = await read(async (tx): Promise<CallResult & { fresh?: boolean }> => {
      const call = await callById(tx, callId)
      if (!call) return refused('not_found', `no call ${callId}`)
      if (call.status === 'live' && call.colleague_id === by.personId) return { ok: true, call, fresh: false }
      if (call.status !== 'ringing') return refused('conflict', call.status === 'live' ? 'a colleague already answered' : 'the call is over')
      // The mode from the guest's language as it is now; the room a fresh secret.
      const [row] = await tx.unsafe<CallRow[]>(
        `update calls set status = 'live', colleague_id = $2, answered_at = $3, voice_mode = $4, room = $5
         where id = $1 and status = 'ringing' returning ${COLUMNS}`,
        [callId, by.personId, at, voiceModeFor(call.guest_language), randomBytes(16).toString('hex')],
      )
      return row ? { ok: true, call: row, fresh: true } : refused('conflict', 'a colleague already answered')
    })
    if (!claimed.ok || !claimed.fresh) return claimed.ok ? { ok: true, call: claimed.call } : claimed
    const refusal = await asColleague(by, `call:${callId}:answer`, { type: 'staff.tookOver', caseId: claimed.call.case_id })
    if (!refusal) return { ok: true, call: claimed.call }
    // Casework refused (not Guest Communication, case resolved): the call rings on for someone who may.
    await read((tx) => tx`update calls set status = 'ringing', colleague_id = null, answered_at = null, room = null where id = ${callId}`)
    return { ok: false, refusal }
  }

  /** The live call the colleague holds; a refusal otherwise. */
  async function heldBy(by: Colleague, callId: string): Promise<CallResult> {
    const call = await read((tx) => callById(tx, callId))
    if (!call) return refused('not_found', `no call ${callId}`)
    if (call.status !== 'live') return refused('conflict', call.status === 'ringing' ? 'nobody answered the call yet' : 'the call is over')
    if (call.colleague_id !== by.personId) return refused('not_allowed', 'another colleague is on this call')
    return { ok: true, call }
  }

  /**
   * A colleague calls the guest of a case (Call guest on the case page): a call
   * starts at once and is theirs, and they hold the guest's conversation, as
   * when answering. The guest's language comes from the last thing she wrote,
   * so what the colleague says reaches her translated. A call already open on
   * the case is answered instead (it rang) or given back (it is theirs);
   * another colleague's call is refused. Casework decides who may talk to the
   * guest: when it refuses, no call is left behind.
   */
  async function dial(by: Colleague, caseId: string, attempt = 1): Promise<CallResult> {
    const kase = await read(async (tx) => {
      const [row] = await tx<{ id: string; reservation_resource_id: string | null; status: string; last_said: string | null }[]>`
        select c.id, c.reservation_resource_id, c.status::text as status,
          (select m.body from messages m where m.reservation_resource_id = c.reservation_resource_id and m.author_kind = 'guest'
           order by m.created_at desc limit 1) as last_said
        from cases c where c.id = ${caseId}`
      return row ?? null
    })
    if (!kase) return refused('not_found', `no case ${caseId}`)
    if (!kase.reservation_resource_id) return refused('conflict', 'an unverified contact has no stay to call: reach them by phone or email')
    if (kase.status === 'resolved') return refused('conflict', 'the case is resolved')
    const open = await read(async (tx) => {
      const [row] = await tx.unsafe<CallRow[]>(`select ${COLUMNS} from calls where case_id = $1 and status <> 'ended'`, [caseId])
      return row ?? null
    })
    if (open) {
      if (open.status === 'ringing') return answer(by, open.id)
      return open.colleague_id === by.personId ? { ok: true, call: open } : refused('not_allowed', 'another colleague is on a call with this guest')
    }
    const guestLanguage = kase.last_said ? (await language.translate(kase.last_said, 'en')).from : 'en'
    const created = await read(async (tx) => {
      const [row] = await tx.unsafe<CallRow[]>(
        `insert into calls (case_id, reservation_resource_id, guest_language, rang_at) values ($1, $2, $3, $4)
         on conflict (case_id) where status <> 'ended' do nothing returning ${COLUMNS}`,
        [caseId, kase.reservation_resource_id, guestLanguage, clock.now()],
      )
      return row ?? null
    })
    // Someone else's call started meanwhile: answer or refuse as above (once; a second clash is a conflict).
    if (!created) return attempt === 1 ? dial(by, caseId, 2) : refused('conflict', 'the call changed meanwhile, try again')
    const answered = await answer(by, created.id)
    // Casework refused (not Guest Communication…): the call never really started.
    if (!answered.ok) await read((tx) => tx`delete from calls where id = ${created.id} and status = 'ringing' and colleague_id is null`)
    return answered
  }

  /**
   * The colleague says something on the call, in English: their own words, or
   * the agent's draft (Say next). The guest hears it in her language: it goes
   * to her conversation translated (staff.said, or draft.sent for a draft),
   * and her voice screen speaks it. Once per turn id.
   */
  async function say(by: Colleague, callId: string, turn: { id: string; text: string; draftId?: string }): Promise<CallResult> {
    const held = await heldBy(by, callId)
    if (!held.ok) return held
    const { call } = held
    const forGuest = call.guest_language === 'en' ? turn.text : (await language.translate(turn.text, call.guest_language)).text
    const refusal = turn.draftId
      ? await asColleague(by, `call-say:${turn.id}`, { type: 'draft.sent', caseId: call.case_id, draftId: turn.draftId, edited: forGuest })
      : await asColleague(by, `call-say:${turn.id}`, { type: 'staff.said', caseId: call.case_id, text: forGuest })
    if (refusal) return { ok: false, refusal }
    await read(
      (tx) => tx`
        insert into call_lines (call_id, event_id, speaker, said, english, for_guest, at)
        values (${call.id}, ${`call-say:${turn.id}`}, 'colleague', ${turn.text}, ${turn.text}, ${forGuest}, ${clock.now()})
        on conflict (event_id) do nothing`,
    )
    return held
  }

  /** A suggestion made shorter, for the colleague to say. Only for the colleague on the call. */
  async function shorter(by: Colleague, callId: string, text: string): Promise<{ ok: true; text: string } | { ok: false; refusal: Refusal }> {
    const held = await heldBy(by, callId)
    return held.ok ? { ok: true, text: await language.shorten(text) } : held
  }

  /**
   * Ends the call: a summary goes on the case's timeline, and the
   * conversation goes back to the agent (handBack) or stays with the
   * colleague. A ringing call can be ended by any colleague (nobody could take it).
   */
  async function end(by: Colleague, callId: string, options: { handBack: boolean }): Promise<CallResult> {
    const call = await read((tx) => callById(tx, callId))
    if (!call) return refused('not_found', `no call ${callId}`)
    if (call.status === 'ended') return refused('conflict', 'the call is over')
    if (call.status === 'live' && call.colleague_id !== by.personId) return refused('not_allowed', 'another colleague is on this call')
    const at = clock.now()
    const facts = await read(async (tx) => {
      const lines = await tx<{ speaker: 'guest' | 'colleague'; english: string }[]>`
        select speaker, coalesce(english, said) as english from call_lines where call_id = ${call.id} order by at, id`
      const [names] = await tx<{ guest: string; colleague: string | null }[]>`
        select r.guest_full_name as guest, (select name from people where id = ${call.colleague_id ?? by.personId}) as colleague
        from reservations r where r.resource_id = ${call.reservation_resource_id}`
      return { lines, guestName: names?.guest ?? 'The guest', colleagueName: names?.colleague ?? 'A colleague' }
    })
    const minutes = Math.max(1, Math.round((at.getTime() - (call.answered_at ?? call.rang_at).getTime()) / 60_000))
    const summary =
      call.status === 'ringing'
        ? `The guest's call ended before a colleague answered.`
        : await language.summarize({ guestName: facts.guestName, colleagueName: facts.colleagueName, guestLanguage: call.guest_language, minutes, lines: facts.lines })
    const ended = await read(async (tx) => {
      const [row] = await tx.unsafe<CallRow[]>(
        `update calls set status = 'ended', ended_at = $2, summary = $3 where id = $1 and status = $4 returning ${COLUMNS}`,
        [call.id, at, summary, call.status],
      )
      if (!row) return null
      await addToTimeline(
        tx,
        {
          caseId: call.case_id,
          kind: 'call_ended',
          actor: { kind: 'colleague', personId: by.personId },
          visibility: 'internal',
          // The summary itself, so the case's timeline shows it.
          summary: call.status === 'ringing' ? 'Call ended, nobody answered' : `Call with ${facts.guestName.split(/\s+/)[0]}, ${minutes} min. ${summary}`,
          data: { callId: call.id, minutes, lines: facts.lines.length },
        },
        at,
      )
      return row
    })
    if (!ended) return refused('conflict', 'the call changed meanwhile')
    if (options.handBack && call.status === 'live') {
      const refusal = await asColleague(by, `call:${callId}:hand-back`, { type: 'staff.handedBack', caseId: call.case_id })
      // The agent already holds it: nothing to hand back.
      if (refusal && refusal.code !== 'conflict') return { ok: false, refusal }
    }
    return { ok: true, call: ended }
  }

  /** The colleague on the call switches it: voice to voice, or relayed through the agent's voice. */
  async function setMode(by: Colleague, callId: string, mode: VoiceMode): Promise<CallResult> {
    const held = await heldBy(by, callId)
    if (!held.ok) return held
    const [row] = await read((tx) =>
      tx.unsafe<CallRow[]>(`update calls set voice_mode = $2 where id = $1 and status = 'live' returning ${COLUMNS}`, [callId, mode]),
    )
    return row ? { ok: true, call: row } : refused('conflict', 'the call is over')
  }

  /** The guest's live call, with the room to connect to; null while none is live (ringing is not yet a line). */
  async function lineFor(reservationId: string): Promise<GuestLine | null> {
    const [row] = await read((tx) =>
      tx<{ id: string; room: string; voice_mode: VoiceMode; name: string | null }[]>`
        select c.id::text, c.room, c.voice_mode, p.name
        from calls c left join people p on p.id = c.colleague_id
        where c.reservation_resource_id = ${reservationId} and c.status = 'live' and c.room is not null
        order by c.answered_at desc limit 1`,
    )
    // Only her colleague's first name: enough for "You are talking to Lena from Arbio".
    return row ? { callId: row.id, room: row.room, mode: row.voice_mode, colleagueName: row.name?.split(/\s+/)[0] ?? 'A colleague' } : null
  }

  return { handle, answer, dial, say, shorter, end, setMode, lineFor }
}
