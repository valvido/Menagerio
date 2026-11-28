// Words for Arbio's teams and why a change failed. Pure, no React.
import type { CaseOutcome } from '../../../../domain/events'

const TEAMS: Record<string, string> = {
  property_management_de: 'Property Management · Berlin',
  property_management_at: 'Property Management · Vienna',
  guest_comm_de_at: 'Guest Communication',
  guest_experience: 'Guest Experience',
  central_ops: 'Central Ops',
  finops: 'FinOps',
}

/** A team's name as people say it. Outside companies (CleanCrew Berlin) already are. */
export const teamLabel = (name: string) => TEAMS[name] ?? name

/** "the job is done" as a sentence: "The job is done." */
const sentence = (reason: string) => {
  const text = reason.trim()
  if (!text) return 'Not possible right now.'
  return `${text[0].toUpperCase()}${text.slice(1)}${/[.!?]$/.test(text) ? '' : '.'}`
}

/** Reasons a send can fail (the api module's ApiError reasons), in words. */
const FAILED: Record<string, string> = {
  invalid: 'That did not work. Please reload and try again.',
  forbidden: 'You may not do this.',
  signed_out: 'You are signed out. Please sign in again.',
  unavailable: 'No connection to Arbio. Try again in a moment.',
}

/**
 * What went wrong with a change, for the person who made it, or null when it
 * went through: casework's reason when it refused, otherwise why the send failed.
 */
export function failureOf(result: { outcome: CaseOutcome } | { error: { reason?: string } }): string | null {
  if ('outcome' in result) return result.outcome.refused ? sentence(result.outcome.refused.reason) : null
  return FAILED[result.error.reason ?? ''] ?? FAILED.unavailable
}
