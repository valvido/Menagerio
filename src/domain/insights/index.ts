// The numbers on the admin Overview, as GET /api/insights/overview answers them.

/** A median over some cases; null when there were none. */
export type MedianOver = { median: number | null; cases: number }

export type InsightsOverview = {
  /** The moment the numbers are for (the server's clock). */
  at: string
  /** Cases opened today (Berlin), and how many of them Guest Communication never had to step in on. */
  today: { opened: number; withoutPerson: number; resolved: number; resolvedWithoutPerson: number }
  /** Cases whose latest turn is "needs you" (handed to a person, not taken over yet). */
  needsYouNow: number
  /** Seconds from a guest's first message on a case to the first answer they got, last 24 hours. */
  firstReplySeconds: MedianOver
  /** Minutes from a case being opened to it being resolved, for cases resolved in the last 7 days. */
  timeToFixMinutes: MedianOver
  /** Where the numbers come from: ClickHouse, or the server's in-memory log without ClickHouse keys. */
  source: 'clickhouse' | 'memory'
}
