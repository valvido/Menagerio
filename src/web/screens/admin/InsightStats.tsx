import { useEffect, useState } from 'react'
import type { InsightsOverview } from '../../../domain/insights'
import { Card, Display, Mono, Text } from '../../ui'
import { fetchInsights } from './insightsApi'
import { insightCards } from './logic/insights'

const EVERY_MS = 60_000

/** The agent's share, first reply and time to fix (design: Admin-Overview), refreshed every minute. Shows nothing until the server answers. */
export function InsightStats() {
  const [overview, setOverview] = useState<InsightsOverview | null>(null)

  useEffect(() => {
    let live = true
    const load = () => void fetchInsights().then((o) => live && o && setOverview(o))
    load()
    const timer = setInterval(load, EVERY_MS)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [])

  if (!overview) return null
  return (
    <section aria-label="How the agent is doing" className="adm-stats">
      {insightCards(overview).map((card) => (
        <Card key={card.label} className="adm-stat">
          <Mono size="sm" className="muted">
            {card.label}
          </Mono>
          <Display size={48} as="span">
            {card.value}
          </Display>
          <Text size="sm" tone="sec">
            {card.detail}
          </Text>
        </Card>
      ))}
    </section>
  )
}
