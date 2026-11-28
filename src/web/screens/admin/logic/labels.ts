// Words the admin screens show for stored values. Plain data, no React.
import type { Tables } from '../../../../domain/db.types'

type Enums = { reason: NonNullable<Tables<'cases'>['needs_you_reason']>; kind: Tables<'jobs'>['kind']; category: Tables<'rules'>['category'] }

export const NEEDS_YOU_REASON: Record<Enums['reason'], string> = {
  guest_asked: 'Asked for a person',
  agent_unsure: 'Agent unsure',
  rule: 'Rule says so',
  unverified_contact: 'Unverified contact',
  agent_off: 'Agent off or stopped',
}

export const JOB_KIND: Record<Enums['kind'], string> = {
  repair: 'Repair',
  check: 'Check',
  cleaning: 'Cleaning',
  bring_item: 'Bring an item',
  move: 'Move',
}

export const RULE_CATEGORY: Record<Enums['category'], string> = {
  access: 'Access',
  building: 'Building',
  cleaning: 'Cleaning',
  compensation: 'Compensation',
  move: 'Move',
  repair: 'Repair',
  stay: 'Stay',
}
