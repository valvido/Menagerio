import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js'
import { supabase } from '../../session'
import type { RowChange } from '../engine.ts'

let channels = 0

type Filterable = string | number | boolean

/**
 * Subscribes to inserts, updates and deletes on the given tables, on one
 * channel. Realtime checks row-level security per subscriber, so each person
 * only gets the rows they may read. Only one equality filter per table fits
 * Realtime's filter; callers check any others themselves.
 */
export function watchTables<R>(
  watches: { table: string; filter?: Record<string, Filterable> }[],
  handlers: { change(change: RowChange<R>): void; status(up: boolean): void },
): () => void {
  // wait: SUBSCRIBED only once changes really flow, so the reload that follows it leaves no gap.
  let channel = supabase.channel(`live-${++channels}`, { config: { postgres_changes_options: { wait: true } } })
  for (const { table, filter } of watches) {
    const [column, value] = Object.entries(filter ?? {})[0] ?? []
    channel = channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table, ...(column ? { filter: `${column}=eq.${String(value)}` } : {}) },
      (payload: RealtimePostgresChangesPayload<Record<string, unknown>>) => {
        if (payload.eventType === 'DELETE') handlers.change({ kind: 'delete', row: payload.old as Partial<R> })
        else handlers.change({ kind: 'upsert', row: payload.new as R })
      },
    )
  }
  channel.subscribe((status) => handlers.status(status === 'SUBSCRIBED'))
  return () => {
    void supabase.removeChannel(channel)
  }
}
