// The playbook's learned rules: the agent proposes them from past cases,
// Guest Communication approves or rejects them. Rules are not part of a case,
// so this is not a casework event.
import { adminDeskOf, mayDecideLearnedRules } from '../../domain/teams/index.ts'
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

export type Playbook = {
  /**
   * Approve (the rule becomes active, the agent follows it from now on) or
   * reject (it goes back to draft and the agent ignores it) a learned rule
   * waiting for approval. Only Guest Communication may. Two colleagues
   * deciding at once: the first wins, the second gets not_waiting.
   * Throws only when Supabase itself fails.
   */
  decide(by: Colleague, ruleId: string, decision: RuleDecision): Promise<DecideResult>
}

const STATUS_AFTER = { approve: 'active', reject: 'draft' } as const

export function createPlaybook(deps: { db: Db }): Playbook {
  const { db } = deps

  async function teamNameOf(teamId: string): Promise<string | null> {
    const { data, error } = await db.from('people').select('name').eq('id', teamId).eq('type', 'Team').maybeSingle()
    if (error) throw new Error(`reading the team failed: ${error.message}`)
    return data?.name ?? null
  }

  return {
    async decide(by, ruleId, decision) {
      if (by.role !== 'admin' || !by.personId || !by.teamId) return { ok: false, reason: 'forbidden' }
      if (!mayDecideLearnedRules(adminDeskOf(await teamNameOf(by.teamId)))) return { ok: false, reason: 'forbidden' }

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
  }
}
