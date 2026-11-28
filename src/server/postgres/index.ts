import postgres from 'postgres'

// A direct Postgres connection for the writes that need a transaction.
// supabase-js has none, so casework writes through this; browsers keep reading
// through Supabase with row-level security. Postgres has no seam: tests use
// the local Supabase database.

export type Tx = postgres.TransactionSql

export type Pg = {
  /**
   * Runs `fn` in one transaction: everything it writes commits together when
   * it resolves, and rolls back when it throws.
   */
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>
  /** Closes the connections. */
  end(): Promise<void>
}

/** The local Supabase database, used when DATABASE_URL is not set. */
export const LOCAL_DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'

export function createPg(env: NodeJS.ProcessEnv = process.env): Pg {
  const pooled = /pooler\.supabase\.com/.test(env.DATABASE_URL ?? '')
  const sql = postgres(env.DATABASE_URL || LOCAL_DATABASE_URL, {
    max: 5,
    onnotice: () => {},
    connect_timeout: 10,
    // Supabase's pooler in transaction mode cannot keep prepared statements or session settings.
    prepare: !pooled,
    // Nothing slow runs inside a transaction (the model runs between them), so
    // a transaction that waits or idles this long is stuck: end it, free the
    // connection and its locks.
    connection: pooled
      ? {}
      : { statement_timeout: 15_000, lock_timeout: 10_000, idle_in_transaction_session_timeout: 30_000 },
  })
  return {
    transaction: (fn) => sql.begin((tx) => fn(tx)) as never,
    end: () => sql.end(),
  }
}

/** Postgres ended the transaction to break a deadlock, or it waited longer than lock_timeout for a row another transaction holds. */
const RETRIED = new Set(['40P01', '55P03'])

/**
 * Runs `fn` again when Postgres ended its transaction to break a deadlock
 * (40P01) or because a lock it waited for stayed taken past lock_timeout
 * (55P03, e.g. while Try it plays a scenario on the same guest's case), up
 * to `attempts` runs in all. Only for transactions that are safe to run
 * again, such as casework's (handled_events and agentPending make a second
 * run finish what the first started, or answer what it stored).
 */
export async function retryOnDeadlock<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  for (let run = 1; ; run++) {
    try {
      return await fn()
    } catch (error) {
      if (run >= attempts || !RETRIED.has((error as { code?: string }).code ?? '')) throw error
    }
  }
}

const ROLLBACK = Symbol('rollback')

/**
 * Runs `fn` against a Pg whose transactions are savepoints inside one outer
 * transaction, answers what it answered, and rolls everything back: nothing
 * it wrote is ever seen by anyone else (e.g. trying a workflow on a scenario).
 * Rows it changes stay locked until it ends, so keep it short.
 */
export async function sandbox<T>(pg: Pg, fn: (pg: Pg) => Promise<T>): Promise<T> {
  let result: T
  try {
    await pg.transaction(async (outer) => {
      result = await fn({ transaction: (inner) => outer.savepoint((tx) => inner(tx)) as never, end: async () => {} })
      throw ROLLBACK
    })
  } catch (error) {
    if (error !== ROLLBACK) throw error
  }
  return result!
}
