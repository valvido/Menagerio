// The step catalog: every kind of step a workflow can have, in one place.
// Each type declares its fields, its outcomes and the agent tools it uses.
// Words follow GLOSSARY.md: a "ticket" on the canvas is a job in code.
import type { EventType } from '../../events/index.ts'

/** How a step ended. Each outcome is an edge on the canvas that leads to the next step. */
export const OUTCOMES = ['worked', 'failed', 'timed_out'] as const
export type Outcome = (typeof OUTCOMES)[number]

/** Which model and how much reasoning the agent uses; the server maps each level to a Gemini model and thinking level. */
export const AGENT_LEVELS = ['fast', 'balanced', 'careful'] as const
export type AgentLevel = (typeof AGENT_LEVELS)[number]

export const LEVELS: Record<AgentLevel, { label: string; timeBudgetSeconds: number }> = {
  fast: { label: 'Fast', timeBudgetSeconds: 10 },
  balanced: { label: 'Balanced', timeBudgetSeconds: 30 },
  careful: { label: 'Careful', timeBudgetSeconds: 90 },
}

/**
 * Whether a step that acts on the world runs on its own. Night is 23:00 to
 * 07:00 Berlin time, when Guest Communication has only the night phone.
 *   runs           the agent does it
 *   asks_at_night  the agent does it by day, asks the night phone at night
 *   asks           the agent always asks a person first
 */
export const ACTS = ['runs', 'asks_at_night', 'asks'] as const
export type Acts = (typeof ACTS)[number]
export const ACTS_LABEL: Record<Acts, string> = { runs: 'Runs', asks_at_night: 'Runs, asks at night', asks: 'Asks a person' }

/**
 * The agent's tools a step may use. Today's casework and doors tools, plus
 * updateJob (package 11), checkLock, notifyOnCall and resolveCase (added with
 * the workflow runtime). An agent step gets only its own tools.
 */
export const AGENT_TOOLS = [
  'reply',
  'openJob',
  'updateJob',
  'offerDecision',
  'handToPerson',
  'guestConfirmed',
  'resolveCase',
  'checkLock',
  'unlockDoor',
  'giveBackupKey',
  'changeLockBatteries',
  'notifyOnCall',
  'webLookup',
  // The agent does what Guest Communication does (package 31): outside parties by (mock) email,
  // technicians booked, wifi details, compensation within its limits, and the stay changes.
  'sendEmail',
  'bookTechnician',
  'giveWifiDetails',
  'giveCompensation',
  'askForCompensation',
  'lateCheckOut',
  'extendStay',
  'bookParking',
  'findAnotherPlace',
  'emailBuildingManagement',
] as const
export type AgentTool = (typeof AGENT_TOOLS)[number]

/** The events that can start a workflow. */
export const TRIGGER_EVENTS = ['guest.said', 'device.reported', 'job.changed', 'partner.reported', 'time.passed'] as const satisfies readonly EventType[]
export type TriggerEvent = (typeof TRIGGER_EVENTS)[number]
export const TRIGGER_LABEL: Record<TriggerEvent, string> = {
  'guest.said': 'Guest says',
  'device.reported': 'Lock report',
  'job.changed': 'Job update',
  'partner.reported': 'Partner reports',
  'time.passed': 'Timer',
}

// Choices shared with the rest of Menagerio. The teams are the kinds of team
// that serve a city (casework picks Berlin's or Vienna's from the stay).
const DOORS = { gate: 'courtyard gate', house_door: 'house door', apartment_door: 'apartment door' } as const
const TEAMS = { property_management: 'Property Management', cleaning_partner: 'Cleaning partner', guest_experience: 'Guest Experience' } as const
const JOB_KINDS = { repair: 'repair', check: 'check', cleaning: 'cleaning', bring_item: 'bring an item' } as const
const URGENCIES = { urgent: 'urgent', high: 'high', medium: 'medium', low: 'low' } as const
const SCOPES = { reservation: 'this stay', unit: 'this unit', building: 'the whole building' } as const
const ON_CALL = { night_phone: 'the night phone', property_management_on_call: 'Property Management on call' } as const
const JOB_CHANGES = { hand_to: 'hand to another team', urgency: 'change the urgency', cancel: 'cancel', close: 'close as done' } as const
const HANDOVER_REASONS = { rule: 'the workflow says so', agent_unsure: 'the agent is unsure' } as const
const WAIT_FOR = { time: 'a time', ...TRIGGER_LABEL } as const
/**
 * Who a "send an email" step writes to, by role: casework finds the address for
 * the stay's city. Owners are not here: owners talk only to Property Management.
 */
export const EMAIL_TO = {
  cleaning_partner: 'the cleaning partner',
  technician: 'the technician booked for the case',
  property_management: 'Property Management',
  guest_experience: 'Guest Experience',
  central_ops: 'Central Ops',
  finops: 'FinOps',
} as const
export type EmailTo = keyof typeof EMAIL_TO
/** The trades of outside technicians: casework picks the company for the stay's city. */
export const TRADES = {
  heating_plumbing: 'heating and plumbing',
  electrician: 'electrician',
  appliances: 'appliances',
  pest_control: 'pest control',
} as const
export type Trade = keyof typeof TRADES

type Options = Readonly<Record<string, string>>

/** One field of a step, as the side panel shows it and as values are checked. */
export type FieldSpec = { label: string; required: boolean } & (
  | { kind: 'text' }
  | { kind: 'number'; min: number; max: number; unit?: 'min' | '%' }
  | { kind: 'choice'; options: Options }
  | { kind: 'tools' }
  /** The id of an earlier step of this type, e.g. the open_job step whose job update_job changes. */
  | { kind: 'step'; stepType: StepType }
)

/** Each step type's fields and their values. A draft may leave any of them empty. */
export type StepFields = {
  ask_guest: { question: string; waitMinutes: number }
  tell_guest: { message: string }
  check_lock: { door: keyof typeof DOORS; minBatteryPercent: number }
  unlock_door: { door: keyof typeof DOORS }
  give_key_box_code: Record<never, never>
  open_job: {
    kind: keyof typeof JOB_KINDS
    team: keyof typeof TEAMS
    urgency: keyof typeof URGENCIES
    scope: keyof typeof SCOPES
    title: string
    details: string
    guestLine: string
  }
  update_job: { job: string; change: keyof typeof JOB_CHANGES; team: keyof typeof TEAMS; urgency: keyof typeof URGENCIES; reason: string }
  notify_on_call: { who: keyof typeof ON_CALL; message: string }
  send_email: { to: EmailTo; subject: string; message: string }
  book_technician: { job: string; trade: Trade; message: string }
  wait: { for: keyof typeof WAIT_FOR; what: string; minutes: number }
  branch: { condition: string }
  agent_decides: { goal: string; tools: AgentTool[] }
  hand_to_person: { reason: keyof typeof HANDOVER_REASONS; note: string }
  resolve_case: { guestLine: string }
}
export type StepType = keyof StepFields
export type FieldValue = string | number | AgentTool[]

type StepTypeSpec<T extends StepType> = {
  /** As the step picker shows it. */
  label: string
  /** The node's tag on the canvas. */
  group: 'Ask' | 'Act' | 'Wait' | 'Branch' | 'Agent' | 'End'
  fields: { [K in keyof StepFields[T]]-?: FieldSpec }
  /** Fields required only for one value of another field. */
  requiredWhen?: { [K in keyof StepFields[T]]?: { field: keyof StepFields[T]; is: string } }
  /** The outcomes it ends with. None: the run ends here. */
  outcomes: readonly Outcome[]
  /** How the canvas names an outcome, when not worked, failed, timed out. */
  outcomeLabels?: Partial<Record<Outcome, string>>
  /** How the run ends after this step. Only for steps without outcomes. */
  ends?: 'resolved' | 'handed_to_person'
  /** The model decides (at the workflow's level, or the step's own); otherwise code runs it. */
  needsModel: boolean
  /** Acts on the world, so a step may be set to ask a person first (see Acts). */
  acts: boolean
  tools: readonly AgentTool[]
  /** The step in plain words, from its fields. */
  describe(fields: Partial<StepFields[T]>): string
}

const text = (label: string, required = true): FieldSpec => ({ kind: 'text', label, required })
const choice = (label: string, options: Options, required = true): FieldSpec => ({ kind: 'choice', label, options, required })
const minutes = (label: string): FieldSpec => ({ kind: 'number', label, required: true, min: 1, max: 7 * 24 * 60, unit: 'min' })
const or = (value: string | undefined, fallback: string) => (value && value.trim() ? value : fallback)
const quote = (value: string | undefined) => (value ? `“${value}”` : '…')

export const STEP_TYPES: { [T in StepType]: StepTypeSpec<T> } = {
  ask_guest: {
    label: 'Ask the guest',
    group: 'Ask',
    fields: { question: text('Question'), waitMinutes: minutes('Wait for an answer') },
    outcomes: ['worked', 'timed_out'],
    outcomeLabels: { worked: 'answered', timed_out: 'no answer' },
    needsModel: true,
    acts: false,
    tools: ['reply'],
    describe: (f) => `Ask the guest ${quote(f.question)}`,
  },
  tell_guest: {
    label: 'Tell the guest',
    group: 'Ask',
    fields: { message: text('Message') },
    outcomes: ['worked'],
    needsModel: false,
    acts: false,
    tools: ['reply'],
    describe: (f) => `Tell the guest ${quote(f.message)}`,
  },
  check_lock: {
    label: 'Check the lock',
    group: 'Act',
    fields: {
      door: choice('Door', DOORS),
      minBatteryPercent: { kind: 'number', label: 'Battery at least', required: false, min: 0, max: 100, unit: '%' },
    },
    outcomes: ['worked', 'failed'],
    outcomeLabels: { worked: 'reachable', failed: 'not reachable' },
    needsModel: false,
    acts: false,
    tools: ['checkLock'],
    describe: (f) =>
      `Check the ${f.door ? DOORS[f.door] : 'door'}'s lock` + (f.minBatteryPercent !== undefined ? `, battery at least ${f.minBatteryPercent}%` : ''),
  },
  unlock_door: {
    label: 'Unlock the door',
    group: 'Act',
    fields: { door: choice('Door', DOORS) },
    outcomes: ['worked', 'failed'],
    needsModel: false,
    acts: true,
    tools: ['unlockDoor'],
    describe: (f) => `Open the ${f.door ? DOORS[f.door] : 'door'} remotely`,
  },
  give_key_box_code: {
    label: 'Give the key box code',
    group: 'Act',
    fields: {},
    outcomes: ['worked', 'failed'],
    needsModel: false,
    acts: true,
    tools: ['giveBackupKey'],
    describe: () => 'Give the guest the key box code, open a job until the key is back',
  },
  open_job: {
    label: 'Open a job for a team',
    group: 'Act',
    fields: {
      kind: choice('Kind', JOB_KINDS),
      team: choice('Team', TEAMS),
      urgency: choice('Urgency', URGENCIES),
      scope: choice('Covers', SCOPES),
      title: text('Title'),
      details: text('Details', false),
      guestLine: text('Tell the guest', false),
    },
    outcomes: ['worked'],
    needsModel: false,
    acts: true,
    tools: ['openJob'],
    describe: (f) =>
      `Open ${f.urgency === 'urgent' ? 'an urgent' : 'a'} ${f.kind ? `${JOB_KINDS[f.kind]} ` : ''}job for ${f.team ? TEAMS[f.team] : 'a team'}` +
      (f.urgency && f.urgency !== 'urgent' ? ` (${f.urgency})` : '') +
      (f.title ? `: ${f.title}` : ''),
  },
  update_job: {
    label: 'Update a job',
    group: 'Act',
    fields: {
      job: { kind: 'step', label: 'The job opened in step', required: true, stepType: 'open_job' },
      change: choice('Change', JOB_CHANGES),
      team: choice('To team', TEAMS, false),
      urgency: choice('New urgency', URGENCIES, false),
      reason: text('Reason', false),
    },
    requiredWhen: { team: { field: 'change', is: 'hand_to' }, urgency: { field: 'change', is: 'urgency' }, reason: { field: 'change', is: 'cancel' } },
    outcomes: ['worked', 'failed'],
    needsModel: false,
    acts: true,
    tools: ['updateJob'],
    describe: (f) =>
      f.change === 'hand_to'
        ? `Hand the job to ${f.team ? TEAMS[f.team] : 'another team'}`
        : f.change === 'urgency'
          ? `Make the job ${f.urgency ? URGENCIES[f.urgency] : '…'}`
          : f.change
            ? `${JOB_CHANGES[f.change][0].toUpperCase()}${JOB_CHANGES[f.change].slice(1)} the job`
            : 'Update the job',
  },
  notify_on_call: {
    label: 'Notify whoever is on call',
    group: 'Act',
    fields: { who: choice('Who', ON_CALL), message: text('Message') },
    outcomes: ['worked', 'failed'],
    outcomeLabels: { failed: 'nobody on call' },
    needsModel: false,
    acts: false,
    tools: ['notifyOnCall'],
    describe: (f) => `Text ${f.who ? ON_CALL[f.who] : 'whoever is on call'}: ${quote(f.message)}`,
  },
  send_email: {
    label: 'Send an email',
    group: 'Act',
    fields: { to: choice('To', EMAIL_TO), subject: text('Subject'), message: text('Message') },
    outcomes: ['worked', 'failed'],
    outcomeLabels: { failed: 'no address' },
    needsModel: false,
    acts: true,
    tools: ['sendEmail'],
    describe: (f) => `Email ${f.to ? EMAIL_TO[f.to] : '…'}: ${quote(f.subject)}`,
  },
  book_technician: {
    label: 'Book a technician',
    group: 'Act',
    fields: {
      job: { kind: 'step', label: 'For the job opened in step', required: true, stepType: 'open_job' },
      trade: choice('Trade', TRADES),
      message: text('What to tell them', false),
    },
    outcomes: ['worked', 'failed'],
    outcomeLabels: { failed: 'nobody for this trade' },
    needsModel: false,
    acts: true,
    tools: ['bookTechnician'],
    describe: (f) => `Book ${f.trade ? `a ${TRADES[f.trade]} technician` : 'a technician'} by email for the job`,
  },
  wait: {
    label: 'Wait',
    group: 'Wait',
    fields: { for: choice('For', WAIT_FOR), what: text('What counts', false), minutes: minutes('At most') },
    outcomes: ['worked', 'timed_out'],
    needsModel: false,
    acts: false,
    tools: [],
    describe: (f) =>
      f.for === 'time' || !f.for
        ? `Wait ${f.minutes ?? '…'} min`
        : `Wait up to ${f.minutes ?? '…'} min for ${or(f.what, WAIT_FOR[f.for].toLowerCase())}`,
  },
  branch: {
    label: 'Branch on a condition',
    group: 'Branch',
    fields: { condition: text('Condition') },
    outcomes: ['worked', 'failed'],
    outcomeLabels: { worked: 'yes', failed: 'no' },
    needsModel: true,
    acts: false,
    tools: [],
    describe: (f) => `Check: ${or(f.condition, '…')}`,
  },
  agent_decides: {
    label: 'Agent decides',
    group: 'Agent',
    fields: { goal: text('Goal'), tools: { kind: 'tools', label: 'Tools it may use', required: true } },
    outcomes: ['worked', 'failed', 'timed_out'],
    needsModel: true,
    acts: false,
    tools: [],
    describe: (f) => `Agent works towards: ${or(f.goal, '…')}` + (f.tools?.length ? ` (may use ${f.tools.join(', ')})` : ''),
  },
  hand_to_person: {
    label: 'Hand to a person',
    group: 'End',
    fields: { reason: choice('Why', HANDOVER_REASONS), note: text('Handover note says', false) },
    outcomes: [],
    ends: 'handed_to_person',
    needsModel: false,
    acts: false,
    tools: ['handToPerson'],
    describe: (f) => 'Hand to a person in Guest Communication with a handover note' + (f.note ? `: ${f.note}` : ''),
  },
  resolve_case: {
    label: 'Resolve the case',
    group: 'End',
    fields: { guestLine: text('Tell the guest', false) },
    outcomes: [],
    ends: 'resolved',
    needsModel: false,
    acts: false,
    tools: ['resolveCase'],
    describe: (f) => 'Resolve the case' + (f.guestLine ? `, telling the guest ${quote(f.guestLine)}` : ''),
  },
}

export const STEP_TYPE_NAMES = Object.keys(STEP_TYPES) as StepType[]

/** The catalog entry of a step type, typed loosely for code that handles any step. */
export const specOf = (type: StepType): StepTypeSpec<StepType> => STEP_TYPES[type] as unknown as StepTypeSpec<StepType>

/** How the canvas names an outcome of this step type: yes and no on a branch. */
export const outcomeLabel = (type: StepType, outcome: Outcome): string =>
  specOf(type).outcomeLabels?.[outcome] ?? { worked: 'worked', failed: 'failed', timed_out: 'timed out' }[outcome]
