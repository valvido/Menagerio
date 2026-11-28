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
  const sql = postgres(env.DATABASE_URL || LOCAL_DATABASE_URL, {
    max: 5,
    onnotice: () => {},
    // Supabase's pooler in transaction mode cannot keep prepared statements.
    prepare: !/pooler\.supabase\.com/.test(env.DATABASE_URL ?? ''),
  })
  return {
    transaction: (fn) => sql.begin((tx) => fn(tx)) as never,
    end: () => sql.end(),
  }
}
