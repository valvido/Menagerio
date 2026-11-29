import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Database } from '../../../domain/db.types.ts'
import { supabase } from '../../session'
import { byColumn, createLive, mergeRow, type Connection, type RowChange } from '../engine.ts'
import { watchTables } from './realtime.ts'

export type Table = keyof Database['public']['Tables']
export type Row<T extends Table> = Database['public']['Tables'][T]['Row']

type Filterable = string | number | boolean

export type LiveOptions<T extends Table> = {
  /** Only rows where each column equals the value. */
  filter?: Partial<Record<keyof Row<T> & string, Filterable>>
  /** Sort order. Default: as loaded, new rows at the end. */
  order?: { column: keyof Row<T> & string; ascending?: boolean }
  /** The row's identity. Default: its id column. Needed for tables without one (case_jobs, job_members). */
  key?: (row: Partial<Row<T>>) => string
  /** False: load nothing and stay empty, e.g. while the session is not there yet. Default true. */
  enabled?: boolean
}

export type LiveRows<R> = {
  /** Empty until the first load answers. */
  rows: R[]
  /** True until the first load answers, and during reloads. */
  loading: boolean
  connection: Connection
  /** The last load failed; rows are from before. */
  error: string | null
  /** Loads again now. Resolves once that load was answered; never rejects. */
  reload: () => Promise<void>
}

export type LiveValue<V> = Omit<LiveRows<never>, 'rows'> & { value: V | undefined }

/** A table whose changes make a query load again. */
export type Watch = { table: Table; filter?: Record<string, Filterable> }

const idKey = (row: Partial<Record<string, unknown>>) => String(row.id)

type State<V> = { value: V | undefined; loading: boolean; connection: Connection; error: string | null }
const INITIAL = { value: undefined, loading: true, connection: 'connecting', error: null } as const
const DISABLED = { value: undefined, loading: false, connection: 'live', error: null } as const

/**
 * Rows of one table, kept live. Loads with a normal select (row-level security
 * filters it), follows inserts and updates through Realtime, merges them by
 * key, reloads after a reconnect and when the tab becomes visible again.
 */
export function useLive<T extends Table>(table: T, options: LiveOptions<T> = {}): LiveRows<Row<T>> {
  type R = Row<T>
  const { filter, order, key = idKey, enabled = true } = options
  const keyRef = useRef(key)
  useLayoutEffect(() => {
    keyRef.current = key
  })
  const spec = JSON.stringify({ table, filter, order, enabled })
  const [state, setState] = useState<State<R[]> & { spec: string }>({ ...INITIAL, spec })
  const reloadRef = useRef<() => Promise<void>>(() => Promise.resolve())

  useEffect(() => {
    if (!enabled) return
    const entries = Object.entries(filter ?? {}) as [string, Filterable][]
    const rules = {
      key: (row: Partial<R>) => keyRef.current(row),
      keep: (row: R) => entries.every(([column, value]) => (row as Record<string, unknown>)[column] === value),
      order: order ? byColumn<R>(order.column, order.ascending ?? true, (row) => keyRef.current(row)) : undefined,
    }
    const live = createLive<R[], RowChange<R>>(
      {
        load: async () => {
          let query = supabase.from(table).select('*')
          for (const [column, value] of entries) query = query.eq(column as never, value as never)
          if (order) query = query.order(order.column, { ascending: order.ascending ?? true })
          const { data, error } = await query
          if (error) throw new Error(error.message)
          return data as unknown as R[]
        },
        subscribe: (handlers) => watchTables<R>([{ table, filter: entries[0] && { [entries[0][0]]: entries[0][1] } }], handlers),
      },
      (rows, change) => mergeRow(rows, change, rules),
    )
    reloadRef.current = live.reload
    live.start((next) => setState({ ...next, spec }))
    return stopWithVisibility(live)
    // spec covers table, filter, order and enabled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec])

  const current = !enabled ? DISABLED : state.spec === spec ? state : INITIAL
  return {
    rows: current.value ?? [],
    loading: current.loading,
    connection: current.connection,
    error: current.error,
    reload: () => reloadRef.current(),
  }
}

/**
 * Any read (an RPC such as guest_requests(), or a select with joins), loaded
 * again whenever a watched table changes. For data a person cannot subscribe
 * to directly: guests cannot read cases, so their requests reload when one of
 * their guest-visible events arrives. `name` identifies the query: a new name
 * (or new watches) starts over; `load` itself may change on every render.
 */
export function useLiveQuery<V>(name: string, load: () => Promise<V>, watch: Watch[], enabled = true): LiveValue<V> {
  const loadRef = useRef(load)
  useLayoutEffect(() => {
    loadRef.current = load
  })
  const spec = JSON.stringify({ name, watch, enabled })
  const [state, setState] = useState<State<V> & { spec: string }>({ ...INITIAL, spec })
  const reloadRef = useRef<() => Promise<void>>(() => Promise.resolve())

  useEffect(() => {
    if (!enabled) return
    const live = createLive<V, unknown>(
      { load: () => loadRef.current(), subscribe: (handlers) => watchTables(watch, handlers) },
      () => 'reload',
    )
    reloadRef.current = live.reload
    live.start((next) => setState({ ...next, spec }))
    return stopWithVisibility(live)
    // spec covers name, watch and enabled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec])

  const current = !enabled ? DISABLED : state.spec === spec ? state : INITIAL
  return {
    value: current.value,
    loading: current.loading,
    connection: current.connection,
    error: current.error,
    reload: () => reloadRef.current(),
  }
}

/** Reloads when the tab becomes visible again (phones pause sockets in the background); stops everything on cleanup. */
function stopWithVisibility(live: { reload(): void; stop(): void }) {
  const onVisible = () => {
    if (document.visibilityState === 'visible') live.reload()
  }
  document.addEventListener('visibilitychange', onVisible)
  return () => {
    document.removeEventListener('visibilitychange', onVisible)
    live.stop()
  }
}
