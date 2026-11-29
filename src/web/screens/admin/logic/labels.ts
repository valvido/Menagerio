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

type Jobs = Tables<'jobs'>

/** Where the person holding a job is with it. */
export const JOB_STAGE: Record<NonNullable<Jobs['stage']>, string> = {
  accepted: 'Accepted',
  en_route: 'On the way',
  on_site: 'On site',
  in_progress: 'Working on it',
  done: 'Done',
}

/** What the job report says happened. */
export const JOB_OUTCOME: Record<NonNullable<Jobs['outcome']>, string> = {
  fixed_on_site: 'Fixed on site',
  needs_technician: 'Needs a technician',
  needs_owner_ok: "Needs the owner's OK",
  needs_move: 'Guest needs to move',
}

export const OWNER_CONSENT: Record<NonNullable<Jobs['owner_consent']>, string> = {
  asked: 'Asked, no answer yet',
  given: 'Given',
  refused: 'Refused',
}
