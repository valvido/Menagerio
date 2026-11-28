import { useMemo } from 'react'
import type { Tables } from '../../../domain/db.types'
import { buildBrain, type Brain } from '../../../domain/playbook'
import { useLive } from '../../live'

const byResource = (row: { resource_id?: string }) => String(row.resource_id)
const byJob = (row: { job_id?: number }) => String(row.job_id)

/**
 * The Playbook's brain, built in the browser from the rows a colleague may
 * read (row-level security: staff only) with the same pure function the
 * server uses. Null while the rows load, or when building failed.
 */
export function useBrain(rules: Tables<'rules'>[]): { brain: Brain | null; loading: boolean; error: string | null } {
  const properties = useLive('properties', { key: byResource })
  const units = useLive('units', { key: byResource })
  const people = useLive('people')
  const knowledge = useLive('knowledge', { key: byResource })
  const plan = useLive('cleaning_and_repairs', { key: byJob })
  const emails = useLive('emails')
  const workflows = useLive('workflows')
  const reads = [properties, units, people, knowledge, plan, emails, workflows]
  const loading = reads.some((r) => r.loading)
  const readError = reads.find((r) => r.error)?.error ?? null

  const built = useMemo(() => {
    if (loading) return { brain: null, error: null }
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
      })
      return { brain, error: null }
    } catch (error) {
      return { brain: null, error: error instanceof Error ? error.message : String(error) }
    }
  }, [loading, properties.rows, units.rows, people.rows, knowledge.rows, plan.rows, emails.rows, workflows.rows, rules])

  return { brain: built.brain, loading, error: readError ?? built.error }
}
