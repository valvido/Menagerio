import type { Pg } from './index.ts'

const ROLLBACK = Symbol('rollback')

/**
 * Runs `fn` against a Pg whose transactions are savepoints inside one outer
 * transaction, then rolls everything back. Tests leave the shared local
 * database as they found it, and see each other's writes not at all.
 */
export async function rolledBack(pg: Pg, fn: (pg: Pg) => Promise<void>): Promise<void> {
  try {
    await pg.transaction(async (outer) => {
      await fn({ transaction: (inner) => outer.savepoint((tx) => inner(tx)) as never, end: async () => {} })
      throw ROLLBACK
    })
  } catch (error) {
    if (error !== ROLLBACK) throw error
  }
}
