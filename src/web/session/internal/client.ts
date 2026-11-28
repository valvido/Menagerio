import { createClient } from '@supabase/supabase-js'
import type { Database } from '../../../domain/db.types.ts'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY
if (!url || !anonKey) throw new Error('VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY must be set (see .env.example)')

/** The browser's Supabase client: the anon key plus whoever is signed in. Row-level security decides what it reads. */
export const supabase = createClient<Database>(url, anonKey)
