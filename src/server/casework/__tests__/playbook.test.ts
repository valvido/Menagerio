import { afterAll, describe, expect, it } from 'vitest'
import type { AgentContext, AgentModel, ToolCall } from '../../agent/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { stayChangeTools } from '../../stay-changes/index.ts'
import { createCasework } from '../index.ts'
import { ANNA, query, said } from './fixtures.ts'

// The Playbook's seeded workflows (supabase/seed_playbook.sql) run as Arbio
// works (data/HOW_WE_WORK.md). With a stand-in model that picks the workflow
// and answers each step plainly, against the local database (rolled back).
// Anna leaves Loft 31 on Tue 1 Dec at 11:00; the next guest arrives at 15:00.

const root = createPg()
afterAll(() => root.end())

const LATE_CHECK_OUT = '8a0c1f3e-5b1d-4c2a-9f00-000000000003'
const LATER = 'Could I check out later on my last day?'
const YES = /^\s*yes/i

const call = (name: string, args: Record<string, unknown> = {}): ToolCall => ({ name, args })
const lastGuestText = (context: AgentContext) => [...context.messages].reverse().find((m) => m.from === 'guest')?.text ?? ''

/** Picks the late check-out workflow, then works each step with its own tools: what Gemini is asked to do. */
const model: AgentModel = {
  name: 'playbook',
  async decide(context, tools) {
    const step = context.step
    if (!step) {
      const workflow = context.workflows?.find((w) => w.id === LATE_CHECK_OUT)
      return workflow ? [call('openCase', { title: 'Late check-out', guestTitle: 'Late check-out', urgency: 'low' }), call('followWorkflow', { workflowId: workflow.id })] : []
    }
    const yes = YES.test(lastGuestText(context))
    const done = (worked: boolean) => call('stepDone', { outcome: worked ? 'worked' : 'failed' })
    if (step.kind === 'agent_decides' && tools.some((t) => t.name === 'lateCheckOut')) return [call('lateCheckOut', yes ? { accept: true } : {}), done(true)]
    if (step.kind === 'branch') return [done(yes)]
    return [done(true)]
  },
}

const scenario = (fn: (pg: Pg) => Promise<void>) => () => rolledBack(root, fn)

const runOf = async (pg: Pg) =>
  (
    await query<{ status: string; steps: { stepId: string; outcome: string }[] }>(
      pg,
      `select r.status::text, r.steps from workflow_runs r join cases c on c.id = r.case_id where c.reservation_resource_id = $1`,
      [ANNA],
    )
  )[0]
const stayOf = async (pg: Pg) =>
  (
    await query<{ check_out: string; clean: string }>(
      pg,
      `select r.doc ->> 'checkOutTime' as check_out,
              (select c.doc ->> 'scheduledTime' from cleaning_and_repairs c where c.reservation_resource_id = r.resource_id and c.department = 'housekeeping') as clean
       from reservations r where r.resource_id = $1`,
      [ANNA],
    )
  )[0]
// Only what this test queued: its rows carry the transaction's start time (now()), the admin mock's and earlier runs' never do.
const emailedTo = (pg: Pg) =>
  query<{ to_address: string }>(pg, `select to_address from notifications where channel = 'email' and created_at = transaction_timestamp() order by to_address`)

describe('HOW_WE_WORK 1: a guest asks to check out late', () => {
  it(
    'the workflow offers the latest time with its price, and after the guest\'s yes moves the check-out and the cleaning, emails the cleaning partner and resolves',
    scenario(async (pg) => {
      const casework = createCasework({ pg, model, tools: stayChangeTools() })
      const asked = await casework.handle(said(ANNA, LATER))
      expect({ offer: asked.replies.map((r) => /13:00/.test(r.text)), stay: await stayOf(pg) }).toEqual({ offer: [true], stay: { check_out: '11:00', clean: '11:30' } })

      await casework.handle(said(ANNA, 'Yes please'))
      const run = await runOf(pg)
      expect({
        status: run.status,
        path: run.steps.map((s) => `${s.stepId}:${s.outcome}`),
        stay: await stayOf(pg),
        emailed: (await emailedTo(pg)).map((e) => e.to_address),
      }).toEqual({
        status: 'resolved',
        path: ['offer:worked', 'answer:worked', 'accepted:worked', 'book:worked', 'booked:worked'],
        stay: { check_out: '13:00', clean: '13:30' },
        emailed: ['azielinska.399114@guest.booking.example', 'dispo@cleancrew.example'], // the payment link, and the cleaning partner
      })
    }),
  )

  it(
    'a guest who says no keeps their check-out time, and nothing is booked',
    scenario(async (pg) => {
      const casework = createCasework({ pg, model, tools: stayChangeTools() })
      await casework.handle(said(ANNA, LATER))
      const no = await casework.handle(said(ANNA, 'No thanks, we will leave on time.'))
      const run = await runOf(pg)
      expect({ status: run.status, path: run.steps.map((s) => `${s.stepId}:${s.outcome}`), stay: await stayOf(pg), replies: no.replies.length }).toEqual({
        status: 'resolved',
        path: ['offer:worked', 'answer:worked', 'accepted:failed', 'declined:worked'],
        stay: { check_out: '11:00', clean: '11:30' },
        replies: 1,
      })
    }),
  )
})
