// The insight cards on the Overview, from GET /api/insights/overview. Pure, no React.
import type { InsightsOverview } from '../../../../domain/insights'

export type InsightCard = { label: string; value: string; detail: string }

/** "9 s", "4 min", "1 h 30 min"; a dash when there is nothing to measure. */
export function durationLabel(seconds: number | null): string {
  if (seconds === null) return '—'
  if (seconds < 59.5) return `${Math.round(seconds)} s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `${h} h ${m} min` : `${h} h`
}

const cases = (n: number) => `${n} ${n === 1 ? 'case' : 'cases'}`

/** The three cards the design shows next to Needs you: the agent's share today, first reply, time to fix. */
export function insightCards(o: InsightsOverview): InsightCard[] {
  const { opened, withoutPerson } = o.today
  return [
    {
      label: 'Handled by the agent today',
      value: `${withoutPerson} / ${opened}`,
      detail: opened ? `${Math.round((withoutPerson / opened) * 100)}% without a person` : 'No cases yet today',
    },
    {
      label: 'First reply',
      value: durationLabel(o.firstReplySeconds.median),
      detail: o.firstReplySeconds.cases ? `median, last 24 h · ${cases(o.firstReplySeconds.cases)}` : 'No guest messages in 24 h',
    },
    {
      label: 'Time to fix',
      value: o.timeToFixMinutes.median === null ? '—' : durationLabel(o.timeToFixMinutes.median * 60),
      detail: o.timeToFixMinutes.cases ? `median, last 7 days · ${cases(o.timeToFixMinutes.cases)}` : 'Nothing resolved in 7 days',
    },
  ]
}
