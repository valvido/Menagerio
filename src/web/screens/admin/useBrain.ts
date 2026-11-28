import { useMemo, useState } from 'react'
import type { Tables } from '../../../domain/db.types'
import { buildBrain, type Brain } from '../../../domain/playbook'
import { berlinDate } from '../../../domain/time'
import { useLive } from '../../live'
import { readsState } from './logic/brain'

const byResource = (row: { resource_id?: string }) => String(row.resource_id)
const byJob = (row: { job_id?: number }) => String(row.job_id)

/**
 * The Playbook's brain, built in the browser from the rows a colleague may
 * read (row-level security: staff only) with the same pure function the
 * server uses. Null while the rows load for the first time, and when a table
 * could not be read or building failed (`error` says which). A later reload
 * keeps the brain that is on screen.
 */
export function useBrain(rules: Tables<'rules'>[], now?: Date): { brain: Brain | null; loading: boolean; error: string | null } {
  const properties = useLive('properties', { key: byResource })
  const units = useLive('units', { key: byResource })
  const people = useLive('people')
  const knowledge = useLive('knowledge', { key: byResource })
  const plan = useLive('cleaning_and_repairs', { key: byJob })
  const emails = useLive('emails')
  const workflows = useLive('workflows')
  const reservations = useLive('reservations', { key: byResource })
  const reads = [
    { table: 'properties', ...properties },
    { table: 'units', ...units },
    { table: 'people', ...people },
    { table: 'knowledge', ...knowledge },
    { table: 'cleaning_and_repairs', ...plan },
    { table: 'emails', ...emails },
    { table: 'workflows', ...workflows },
    { table: 'reservations', ...reservations },
  ]
  const [builtBefore, setBuiltBefore] = useState(false)
  const { ready, error: readError } = readsState(reads, builtBefore)
  // Remembered during render, not in an effect: the next render already knows.
  if (ready && !builtBefore) setBuiltBefore(true)

  const today = now ? berlinDate(now) : undefined
  const built = useMemo(() => {
    if (!ready) return { brain: null, error: null }
    try {
      const brain = buildBrain({
        properties: properties.rows,
        units: units.rows,
        people: people.rows,
        knowledge: knowledge.rows,
        cleaningAndRepairs: plan.rows,
        emails: emails.rows,
        rules,
        workflows: workflows.rows,
        reservations: reservations.rows,
        today,
      })
      return { brain, error: null }
    } catch (error) {
      return { brain: null, error: error instanceof Error ? error.message : String(error) }
    }
  }, [ready, properties.rows, units.rows, people.rows, knowledge.rows, plan.rows, emails.rows, workflows.rows, reservations.rows, today, rules])

  return { brain: built.brain, loading: !ready && !readError, error: readError ?? built.error }
}
