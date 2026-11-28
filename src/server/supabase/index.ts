import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../domain/db.types.ts'

export type Db = SupabaseClient<Database>

/**
 * The server's Supabase client. It uses the service-role key, which bypasses
 * row-level security: only the server holds it, and it never reaches a browser.
 * Throws when SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing.
 */
export function createServiceClient(env: NodeJS.ProcessEnv = process.env): Db {
  const url = env.SUPABASE_URL
  const key = env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (see .env.example)')
  }
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}
