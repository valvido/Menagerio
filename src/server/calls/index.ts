// Live assist (package 15): a guest on a voice call with a colleague from
// Guest Communication while the agent listens and helps the colleague. The
// case work stays in casework: this module wraps casework.handle so a guest's
// voice turns ring a call and fill its transcript, and adds what a colleague
// does on a call: answer, say, make a suggestion shorter, end it with a summary.
import type { Actor, CaseEvent, CaseOutcome, Refusal } from '../../domain/events/index.ts'
import type { Casework } from '../casework/index.ts'
import type { Clock } from '../clock/index.ts'
import type { Language } from '../language/index.ts'
import type { Pg } from '../postgres/index.ts'
import { assistFor, type Assist } from './internal/assist.ts'
import { callsCore, COLUMNS, type CallResult, type GuestLine, type VoiceMode } from './internal/calls.ts'

export { ruleSteps, workflowSteps, type Assist, type Playbook, type PlaybookStep, type Proposal } from './internal/assist.ts'
export { voiceModeFor } from './internal/calls.ts'
export type { CallResult, CallRow, GuestLine, VoiceMode } from './internal/calls.ts'

type Colleague = Extract<Actor, { kind: 'colleague' }>

export type Calls = {
  /**
   * casework.handle with calls. A guest's voice turn while she has a call
   * becomes a line of it, translated into English for the colleague. A voice
   * turn after which her case waits for a person nobody took yet (she asked
   * for one) rings a call. Every other event passes through unchanged.
   */
  handle(event: CaseEvent): Promise<CaseOutcome>
  /** A colleague answers a ringing call and holds the guest's conversation from now on. First come, first served. */
  answer(by: Colleague, callId: string): Promise<CallResult>
  /**
   * A colleague calls the guest of a case (Call guest): the call starts live and
   * is theirs, and they hold the conversation. An open call on the case is
   * answered (ringing) or returned (theirs); another colleague's is refused.
   */
  dial(by: Colleague, caseId: string): Promise<CallResult>
  /**
   * The colleague on the call says something, in English: their own words, or
   * the agent's draft (draftId). The guest gets it in her language. Once per `id`.
   */
  say(by: Colleague, callId: string, turn: { id: string; text: string; draftId?: string }): Promise<CallResult>
  /** A shorter version of a suggestion, for the colleague on the call. */
  shorter(by: Colleague, callId: string, text: string): Promise<{ ok: true; text: string } | { ok: false; refusal: Refusal }>
  /** Ends the call: its summary goes on the case's timeline; handBack gives the conversation back to the agent. */
  end(by: Colleague, callId: string, options: { handBack: boolean }): Promise<CallResult>
  /**
   * The colleague on the call switches how it is heard: direct (browser to
   * browser, voice to voice) or relayed (translated, spoken by the agent).
   * Only the colleague holding the call.
   */
  setMode(by: Colleague, callId: string, mode: VoiceMode): Promise<CallResult>
  /**
   * The guest's live call: the room her browser connects to, the mode, and
   * her colleague's first name. Null while none is live. Only ever for her own
   * reservation: the room is a secret.
   */
  lineFor(reservationId: string): Promise<GuestLine | null>
  /** What the copilot panel shows for a call; null when there is no such call. */
  assist(callId: string): Promise<Assist | null>
}

/** `casework` is the inner casework: the calls module's own events go straight to it. */
export function createCalls(deps: { pg: Pg; casework: Pick<Casework, 'handle'>; language: Language; clock: Clock }): Calls {
  const core = callsCore(deps)
  return {
    ...core,
    assist: (callId) =>
      deps.pg.transaction(async (tx) => {
        const [call] = await tx.unsafe(
          `select ${COLUMNS} from calls where id = $1`,
          [callId],
        )
        return call ? assistFor(tx, call as never) : null
      }),
  }
}
