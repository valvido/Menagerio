// The live engine: one value kept current from a first load plus a stream of
// changes. No React and no Supabase here; the hooks in index.ts hand it a
// transport. Everything live on every screen goes through this one engine, so
// gaps, duplicates and reconnects are handled once.

/** The connection to Realtime. connecting: not yet subscribed. reconnecting: was live, lost it. */
export type Connection = 'connecting' | 'live' | 'reconnecting'

export type LiveState<V> = {
  /** Undefined until the first load has answered. */
  value: V | undefined
  /** A load is running: the first one, or a reload after a reconnect. */
  loading: boolean
  connection: Connection
  /** The last load failed (the value, if any, is from before). Cleared by the next good load. */
  error: string | null
}

export type Transport<V, C> = {
  load(): Promise<V>
  /**
   * Starts listening. Calls `change` for each change and `status` when the
   * subscription comes up or goes down. Returns the function that stops it.
   */
  subscribe(handlers: { change(change: C): void; status(up: boolean): void }): () => void
}

/**
 * What a change does to the current value: a new value, or 'reload' when the
 * change only says that something moved (for example a guest-visible event
 * that means the request list should be asked for again).
 */
export type Apply<V, C> = (value: V, change: C) => V | 'reload'

export type Live<V> = {
  /** Subscribes and loads. Calls `onState` with every new state. */
  start(onState: (state: LiveState<V>) => void): void
  /** Loads again, for example when the tab becomes visible. Answers to older loads are ignored. */
  reload(): void
  /** Unsubscribes. Nothing is reported afterwards, not even a load still running. */
  stop(): void
}

/**
 * Keeps one value live:
 * - Loads at start, and again every time the subscription comes up, because
 *   changes made while it was down were never sent.
 * - Changes that arrive while a load runs are held and applied on top of its
 *   answer, so nothing between the select and the subscription is lost.
 * - Only the newest load counts; an older answer arriving late is ignored.
 * - A failed load keeps the value from before, with the held changes applied.
 */
export function createLive<V, C>(transport: Transport<V, C>, apply: Apply<V, C>): Live<V> {
  let state: LiveState<V> = { value: undefined, loading: true, connection: 'connecting', error: null }
  let report: ((state: LiveState<V>) => void) | null = null
  let unsubscribe: (() => void) | null = null
  let generation = 0
  /** Changes held while a load runs; null when no load runs. */
  let held: C[] | null = null
  let stopped = false

  const set = (next: Partial<LiveState<V>>) => {
    state = { ...state, ...next }
    if (!stopped) report?.(state)
  }

  const load = () => {
    if (stopped) return
    const mine = ++generation
    held = []
    if (!state.loading) set({ loading: true })
    transport.load().then(
      (loaded) => {
        if (stopped || mine !== generation) return
        const pending = held ?? []
        held = null
        let value = loaded
        for (const change of pending) {
          const next = apply(value, change)
          if (next === 'reload') return load()
          value = next
        }
        set({ value, loading: false, error: null })
      },
      (error: unknown) => {
        if (stopped || mine !== generation) return
        const pending = held ?? []
        held = null
        // Keep what arrived meanwhile on top of the value from before, so a
        // failed reload does not lose changes that were already sent.
        let value = state.value
        if (value !== undefined) {
          for (const change of pending) {
            const next = apply(value, change)
            if (next === 'reload') break // only a load can bring it current; the error says so
            value = next
          }
        }
        set({ value, loading: false, error: error instanceof Error ? error.message : String(error) })
      },
    )
  }

  const onChange = (change: C) => {
    if (stopped) return
    if (held) {
      held.push(change)
      return
    }
    if (state.value === undefined) return load()
    const next = apply(state.value, change)
    if (next === 'reload') return load()
    set({ value: next })
  }

  const onStatus = (up: boolean) => {
    if (stopped) return
    if (up) {
      set({ connection: 'live' })
      load()
    } else if (state.connection === 'live') {
      set({ connection: 'reconnecting' })
    }
  }

  return {
    start(onState) {
      report = onState
      report(state)
      unsubscribe = transport.subscribe({ change: onChange, status: onStatus })
      if (!stopped && held === null && state.value === undefined) load()
    },
    reload: load,
    stop() {
      stopped = true
      unsubscribe?.()
      unsubscribe = null
    },
  }
}

// Rows ---------------------------------------------------------------------------

/** One change to a table, as Realtime sends it. */
export type RowChange<R> = { kind: 'upsert'; row: R } | { kind: 'delete'; row: Partial<R> }

export type RowRules<R> = {
  /** The row's identity. A change for a known key replaces that row. */
  key: (row: Partial<R>) => string
  /** Rows the list keeps; a changed row that no longer matches leaves the list. */
  keep?: (row: R) => boolean
  /** Sort order; without one, new rows go to the end. */
  order?: (a: R, b: R) => number
}

/**
 * Merges one change into a list of rows. Inserts and updates are the same
 * (upsert by key), so a change that arrives twice, or that the load already
 * returned, does no harm. Returns a new list; the old one is not touched.
 */
export function mergeRow<R>(rows: readonly R[], change: RowChange<R>, rules: RowRules<R>): R[] {
  const key = rules.key(change.row)
  const at = rows.findIndex((row) => rules.key(row) === key)
  const next = [...rows]
  const stays = change.kind === 'upsert' && (rules.keep?.(change.row) ?? true)
  if (!stays) {
    if (at >= 0) next.splice(at, 1)
    return at >= 0 ? next : (rows as R[])
  }
  const row = change.row as R
  if (at >= 0) next[at] = row
  else next.push(row)
  return rules.order ? next.sort(rules.order) : next
}

const ISO_TIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/

// Times may come back in different offsets or precisions from a select and from Realtime: compare them as instants.
const comparable = (v: unknown): string | number =>
  typeof v === 'string' && ISO_TIME.test(v) ? Date.parse(v.replace(' ', 'T')) : (v as string | number)

/** Compares rows by one column, nulls last, then by key so the order is stable. */
export function byColumn<R>(column: keyof R, ascending: boolean, key: (row: Partial<R>) => string) {
  return (a: R, b: R): number => {
    const x = a[column] as unknown
    const y = b[column] as unknown
    if (x !== y) {
      if (x === null || x === undefined) return 1
      if (y === null || y === undefined) return -1
      const cmp = comparable(x) < comparable(y) ? -1 : 1
      return ascending ? cmp : -cmp
    }
    const kx = key(a)
    const ky = key(b)
    return kx === ky ? 0 : kx < ky ? -1 : 1
  }
}
