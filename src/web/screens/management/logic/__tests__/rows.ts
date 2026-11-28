// Rows for the management logic tests, as Supabase returns them.
import type { JobRow } from '../jobs'

export const TEAM = '9b16942684b928b98f33f5f4' // Property Management Berlin
export const SOPHIE = 'ee1603d1d91df0af67ac0065'
export const JONAS = '8f743b3dd2a2a18bd68c8663'
export const KOWALCZYK = 'b70fe5232d0d2703da973a5d' // Haustechnik Kowalczyk
export const OTHER_TEAM = 'e309a2241b05cd22a6e76725' // Property Management Vienna

export const at = (hhmm: string) => `2026-11-28T${hhmm}:00+01:00`

export function aJob(fields: Partial<JobRow> = {}): JobRow {
  return {
    cancelled_at: null,
    cancel_reason: null,
    id: 'J-5130',
    kind: 'check',
    title: 'Change lock batteries (5%)',
    details: null,
    scope: 'unit',
    reservation_resource_id: null,
    unit_resource_id: 'unt-04d1cfc2733a',
    property_resource_id: null,
    handed_to_id: TEAM,
    held_by_id: null,
    dispatched_to_id: null,
    follows_job_id: null,
    urgency: 'urgent',
    due_at: at('20:00'),
    planned_for: null,
    booked_for: null,
    status: 'to_do',
    waiting_for: null,
    stage: null,
    decision_options: null,
    decision: null,
    decided_by_id: null,
    decided_at: null,
    owner_consent: null,
    owner_consent_at: null,
    owner_choice: null,
    owner_signed_as: null,
    owner_call_asked_at: null,
    outcome: null,
    report: null,
    reported_at: null,
    checked_by_id: null,
    checked_at: null,
    created_at: at('18:30'),
    updated_at: at('18:30'),
    ...fields,
  }
}
