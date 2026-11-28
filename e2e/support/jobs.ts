// Starting points for scenarios that begin with a job already on someone's
// field route. Written with the server's key, the way casework would have left
// it; only for test setup.
import { createClient } from '@supabase/supabase-js'
import type { Database } from '../../src/domain/db.types.ts'

try {
  process.loadEnvFile()
} catch {
  // No .env: use the real environment.
}

function serviceDb() {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set for e2e setup')
  return createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}

export const PROPERTY_MANAGEMENT_BERLIN = '9b16942684b928b98f33f5f4'
export const SOPHIE_WENDT = 'ee1603d1d91df0af67ac0065'
export const JONAS_ALBRECHT = '8f743b3dd2a2a18bd68c8663'

export type FieldJob = { jobId: string; title: string }

/**
 * An urgent job for Property Management Berlin on a unit (or on a whole
 * building, multi-unit, when `buildingId` is given instead), handed to a
 * colleague who has not accepted it yet (held, no stage): it is on their
 * field route. Opened at `openedAt`, due at `dueAt`.
 */
export async function seedFieldJob(input: {
  title: string
  details?: string
  unitId?: string
  buildingId?: string
  heldById: string
  openedAt: string
  dueAt: string
}): Promise<FieldJob> {
  const db = serviceDb()
  const { data: job, error } = await db
    .from('jobs')
    .insert({
      kind: 'check',
      title: input.title,
      details: input.details ?? null,
      scope: input.buildingId ? 'multi_unit' : 'unit',
      unit_resource_id: input.buildingId ? null : (input.unitId ?? null),
      property_resource_id: input.buildingId ?? null,
      handed_to_id: PROPERTY_MANAGEMENT_BERLIN,
      held_by_id: input.heldById,
      urgency: 'urgent',
      due_at: input.dueAt,
      status: 'to_do',
      created_at: input.openedAt,
      updated_at: input.openedAt,
    })
    .select('id')
    .single()
  if (error) throw new Error(`seeding the job failed: ${error.message}`)

  const { error: eventError } = await db.from('events').insert({
    job_id: job.id,
    kind: 'job_opened',
    actor_kind: 'system',
    visibility: 'internal',
    summary: `Opened: ${input.title}`,
    occurred_at: input.openedAt,
  })
  if (eventError) throw new Error(`seeding the job's timeline failed: ${eventError.message}`)
  return { jobId: job.id, title: input.title }
}

export const KOWALCZYK = 'b70fe5232d0d2703da973a5d'

/**
 * A repair job on a unit, dispatched to the heating technician and waiting
 * for Property Management Berlin to choose one of `options` (Decisions), as
 * the agent leaves it after the technician's call. Opened at `openedAt`.
 */
export async function seedDecisionJob(input: {
  title: string
  details?: string
  unitId: string
  options: { id: string; label: string; costEur?: number; when?: string; needsOwnerConsent: boolean }[]
  openedAt: string
}): Promise<FieldJob> {
  const db = serviceDb()
  const { data: job, error } = await db
    .from('jobs')
    .insert({
      kind: 'repair',
      title: input.title,
      details: input.details ?? null,
      scope: 'unit',
      unit_resource_id: input.unitId,
      handed_to_id: PROPERTY_MANAGEMENT_BERLIN,
      dispatched_to_id: KOWALCZYK,
      urgency: 'high',
      due_at: input.openedAt,
      status: 'waiting',
      waiting_for: 'decision',
      decision_options: input.options,
      created_at: input.openedAt,
      updated_at: input.openedAt,
    })
    .select('id')
    .single()
  if (error) throw new Error(`seeding the job failed: ${error.message}`)
  return { jobId: job.id, title: input.title }
}
