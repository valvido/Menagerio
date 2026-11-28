// The playbook's learned rules: the agent proposes them from past cases,
// Guest Communication approves or rejects them. And the agent's voice: how it
// sounds to guests, which Guest Communication writes. Neither is part of a
// case, so this is not a casework event.
import { adminDeskOf, AGENT_VOICE_MAX, mayDecideLearnedRules, mayEditAgentVoice } from '../../domain/teams/index.ts'
import type { Db } from '../supabase/index.ts'

export type RuleDecision = 'approve' | 'reject'

/** Who asks, from the claims of their verified access token. */
export type Colleague = { role: string | null; personId: string | null; teamId: string | null }

export type DecideResult =
  | { ok: true; rule: { id: string; status: 'active' | 'draft' } }
  /** Not a Guest Communication colleague. */
  | { ok: false; reason: 'forbidden' }
  | { ok: false; reason: 'not_found' }
  /** The rule is not waiting for approval (any more): someone decided first, or it never was learned. */
  | { ok: false; reason: 'not_waiting' }

export type WriteVoiceResult =
  | { ok: true; voice: { id: string; createdAt: string } }
  /** Not a Guest Communication colleague. */
  | { ok: false; reason: 'forbidden' }
  /** Empty, or longer than AGENT_VOICE_MAX. */
  | { ok: false; reason: 'invalid' }
  /** Someone saved a newer version since this one was read: nothing is written, so their words are not lost. */
  | { ok: false; reason: 'stale' }

export type Playbook = {
  /**
   * Approve (the rule becomes active, the agent follows it from now on) or
   * reject (it goes back to draft and the agent ignores it) a learned rule
   * waiting for approval. Only Guest Communication may. Two colleagues
   * deciding at once: the first wins, the second gets not_waiting.
   * Throws only when Supabase itself fails.
   */
  decide(by: Colleague, ruleId: string, decision: RuleDecision): Promise<DecideResult>
  /**
   * Save a new version of the agent's voice; the agent follows it from its
   * next decision. `basedOn` is the version the colleague edited (null: none
   * yet); when a newer one was saved meanwhile, nothing is written (stale).
   * Only Guest Communication may. Throws only when Supabase itself fails.
   */
  writeVoice(by: Colleague, body: string, basedOn: string | null): Promise<WriteVoiceResult>
}

const STATUS_AFTER = { approve: 'active', reject: 'draft' } as const

export function createPlaybook(deps: { db: Db }): Playbook {
  const { db } = deps

  async function teamNameOf(teamId: string): Promise<string | null> {
    const { data, error } = await db.from('people').select('name').eq('id', teamId).eq('type', 'Team').maybeSingle()
    if (error) throw new Error(`reading the team failed: ${error.message}`)
    return data?.name ?? null
  }

  async function deskOf(by: Colleague) {
    if (by.role !== 'admin' || !by.personId || !by.teamId) return null
    return adminDeskOf(await teamNameOf(by.teamId))
  }

  return {
    async decide(by, ruleId, decision) {
      if (!mayDecideLearnedRules(await deskOf(by))) return { ok: false, reason: 'forbidden' }

      const status = STATUS_AFTER[decision]
      // Only while it waits: a conditional update, so a second decision cannot overwrite the first.
      const { data, error } = await db
        .from('rules')
        .update({ status })
        .eq('id', ruleId)
        .eq('status', 'waiting_for_approval')
        .select('id')
        .maybeSingle()
      if (error) throw new Error(`deciding the rule failed: ${error.message}`)
      if (data) return { ok: true, rule: { id: data.id, status } }

      const { data: exists, error: readError } = await db.from('rules').select('id').eq('id', ruleId).maybeSingle()
      if (readError) throw new Error(`reading the rule failed: ${readError.message}`)
      return { ok: false, reason: exists ? 'not_waiting' : 'not_found' }
    },

    async writeVoice(by, body, basedOn) {
      if (!mayEditAgentVoice(await deskOf(by))) return { ok: false, reason: 'forbidden' }
      const text = body.trim()
      if (!text || text.length > AGENT_VOICE_MAX) return { ok: false, reason: 'invalid' }

      const { data: newest, error: readError } = await db
        .from('agent_voices')
        .select('id')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (readError) throw new Error(`reading the agent voice failed: ${readError.message}`)
      if ((newest?.id ?? null) !== basedOn) return { ok: false, reason: 'stale' }

      // replaces_id is unique: of two saves over the same version, the second fails here.
      const { data, error } = await db
        .from('agent_voices')
        .insert({ body: text, written_by_id: by.personId, replaces_id: basedOn })
        .select('id, created_at')
        .single()
      if (error?.code === '23505') return { ok: false, reason: 'stale' }
      if (error) throw new Error(`saving the agent voice failed: ${error.message}`)
      return { ok: true, voice: { id: data.id, createdAt: data.created_at } }
    },
  }
}
