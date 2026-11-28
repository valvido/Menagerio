// The day as seeded, for the Demo page's Reset: Menagerio's own data goes back
// to what `npm run db:reset` leaves (supabase migration demo_reset).
import { retryOnDeadlock, type Pg } from '../../postgres/index.ts'

export type SeededDay = {
  /** Cases, jobs, messages, events, notifications, the Playbook's rules and the locks back as seeded. */
  restore(): Promise<void>
}

/**
 * The database's seeded day. Only for a server running the world (WORLD=on):
 * the database function refuses unless the caller says so, and unless the
 * database was seeded locally.
 */
export function databaseSeededDay(pg: Pg): SeededDay {
  return {
    async restore() {
      // It locks every table of the day; a casework transaction running at the same moment may deadlock with it.
      await retryOnDeadlock(() =>
        pg.transaction(async (tx) => {
          await tx`select set_config('menagerio.world', 'on', true)`
          await tx`select private.reset_demo_day()`
        }),
      )
    },
  }
}
