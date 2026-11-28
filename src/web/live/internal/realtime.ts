import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js'
import { supabase } from '../../session'
import { keepJoined, type RowChange } from '../engine.ts'

let channels = 0

type Filterable = string | number | boolean

/**
 * Subscribes to inserts, updates and deletes on the given tables, on one
 * channel. Realtime checks row-level security per subscriber, so each person
 * only gets the rows they may read. Only one equality filter per table fits
 * Realtime's filter; callers check any others themselves.
 *
 * A channel with tables is live once Realtime confirms the tables ("Subscribed
 * to PostgreSQL"), not when the join is answered: Realtime answers the join
 * even when it then refuses the tables, and such a channel would show live
 * while nothing arrives. A refused channel is joined again (keepJoined).
 */
export function watchTables<R>(
  watches: { table: string; filter?: Record<string, Filterable> }[],
  handlers: { change(change: RowChange<R>): void; status(up: boolean): void },
): () => void {
  return keepJoined(
    (events) => {
      // wait: Realtime confirms the tables only once changes really flow, so the reload that follows leaves no gap.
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
      channel = channel.on('system', {}, (payload: { extension?: string; status?: string }) => {
        if (payload.extension !== 'postgres_changes') return
        // "Unable to subscribe to changes with given parameters": the join stays up, but no change will ever come.
        if (payload.status === 'error') events.refused()
        else if (payload.status === 'ok') events.joined(true)
      })
      channel.subscribe((status) => {
        if (status !== 'SUBSCRIBED') events.joined(false)
        else if (watches.length === 0) events.joined(true)
      })
      return {
        close: () => void supabase.removeChannel(channel),
      }
    },
    handlers.status,
    (run, ms) => {
      const timer = setTimeout(run, ms)
      return () => clearTimeout(timer)
    },
  )
}
