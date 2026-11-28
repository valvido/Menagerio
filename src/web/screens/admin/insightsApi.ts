// The Overview numbers from the server's event log (ClickHouse, or its
// in-memory log): GET /api/insights/overview (src/server/routes/insights.ts).
import type { InsightsOverview } from '../../../domain/insights'
import { supabase } from '../../session'

/** The numbers, or null when signed out or the server cannot answer. */
export async function fetchInsights(): Promise<InsightsOverview | null> {
  const token = (await supabase.auth.getSession()).data.session?.access_token
  if (!token) return null
  try {
    const res = await fetch('/api/insights/overview', { headers: { authorization: `Bearer ${token}` } })
    return res.ok ? ((await res.json()) as InsightsOverview) : null
  } catch {
    return null
  }
}
