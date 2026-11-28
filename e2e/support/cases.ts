// Starting points for scenarios that begin with a case the agent already
// handed to a person. Written with the server's key, the way casework would
// have left it; only for test setup.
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

export type NeedsYouCase = { caseId: string; title: string; draft: string }

/**
 * A case in Needs you: the guest asked for a person, the agent wrote its
 * handover note and a draft reply for whoever takes over.
 */
export async function seedNeedsYouCase(input: {
  reservationId: string
  title: string
  guestSaid: string
  handoverNote: string
  draft: string
}): Promise<NeedsYouCase> {
  const db = serviceDb()
  const { data: c, error } = await db
    .from('cases')
    .insert({
      reservation_resource_id: input.reservationId,
      title: input.title,
      guest_title: input.title,
      status: 'needs_you',
      urgency: 'high',
      needs_you_reason: 'guest_asked',
      handover_note: input.handoverNote,
    })
    .select('id')
    .single()
  if (error) throw new Error(`seeding the case failed: ${error.message}`)

  const { error: messageError } = await db.from('messages').insert([
    { reservation_resource_id: input.reservationId, case_id: c.id, author_kind: 'guest', visibility: 'guest', body: input.guestSaid },
    {
      reservation_resource_id: input.reservationId,
      case_id: c.id,
      author_kind: 'agent',
      visibility: 'internal',
      draft_status: 'open',
      body: input.draft,
    },
  ])
  if (messageError) throw new Error(`seeding the messages failed: ${messageError.message}`)
  return { caseId: c.id, title: input.title, draft: input.draft }
}
