// Rows as the live reads hand them over, for the admin logic tests.
import type { CaseRow, JobRow } from '../cases'
import type { EventRow, MessageRow } from '../timeline'

export const AYLIN = '919ae209cf23eb045146fd17'
export const LENA = '80204b2637f39f058f9823c3'
export const PM_BERLIN = '9b16942684b928b98f33f5f4'
export const GUEST_EXPERIENCE = 'b3ec11eccd4788afec67f392'
/** Saturday 28 Nov 2026, 18:00 in Berlin. */
export const NOW = new Date('2026-11-28T18:00:00+01:00')

export function aCase(fields: Partial<CaseRow> & Pick<CaseRow, 'id'>): CaseRow {
  return {
    reservation_resource_id: 'rsv-198d6c3f0eda',
    title: 'Heating off',
    guest_title: null,
    status: 'in_progress',
    urgency: 'medium',
    rule_id: null,
    needs_you_reason: null,
    handover_note: null,
    taken_over_by_id: null,
    taken_over_at: null,
    guest_confirmed_at: null,
    resolved_at: null,
    agent_level: null,
    agent_paused_at: null,
    agent_paused_by_id: null,
    created_at: '2026-11-28T17:00:00+01:00',
    updated_at: '2026-11-28T17:00:00+01:00',
    ...fields,
  }
}

export function aJob(fields: Partial<JobRow> & Pick<JobRow, 'id'>): JobRow {
  return {
    cancelled_at: null,
    cancel_reason: null,
    kind: 'repair',
    title: 'Heating technician',
    details: null,
    scope: 'unit',
    reservation_resource_id: null,
    unit_resource_id: 'unt-04d1cfc2733a',
    property_resource_id: null,
    handed_to_id: PM_BERLIN,
    held_by_id: null,
    dispatched_to_id: null,
    follows_job_id: null,
    urgency: 'high',
    due_at: '2026-11-28T20:00:00+01:00',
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
    created_at: '2026-11-28T17:00:00+01:00',
    updated_at: '2026-11-28T17:00:00+01:00',
    ...fields,
  }
}

export function aMessage(fields: Partial<MessageRow> & Pick<MessageRow, 'id' | 'created_at'>): MessageRow {
  return {
    reservation_resource_id: 'rsv-198d6c3f0eda',
    case_id: 'C-2040',
    author_kind: 'guest',
    author_person_id: null,
    author_name: null,
    channel: 'chat',
    visibility: 'guest',
    body: 'The heating is off.',
    draft_status: null,
    draft_id: null,
    photo_paths: [],
    ...fields,
  }
}

export function anEvent(fields: Partial<EventRow> & Pick<EventRow, 'id' | 'occurred_at'>): EventRow {
  return {
    case_id: 'C-2040',
    job_id: null,
    kind: 'job_opened',
    summary: 'Job J-5120 opened for Property Management Berlin',
    why: null,
    actor_kind: 'agent',
    actor_person_id: null,
    rule_id: null,
    visibility: 'internal',
    guest_line: null,
    data: {},
    ...fields,
  }
}
