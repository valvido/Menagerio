// The scripted agent: keyword rules that play Arbio's demo situations (S01
// heating, S02 lock battery and the door that won't open) sensibly without a model. Used in tests, and
// whenever no GEMINI_API_KEY is set, so the app works end to end without one.
import { guestLineFor, readAnswer } from '../../../domain/building/index.ts'
import { isClosed, type JobStatus } from '../../../domain/jobs/index.ts'
import { atBerlin, berlinDate } from '../../../domain/time/index.ts'
import type { AgentContext, AgentModel, ToolCall, ToolSpec } from '../index.ts'

const call = (name: string, args: Record<string, unknown> = {}): ToolCall => ({ name, args })
const reply = (text: string) => call('reply', { text })

const WANTS_PERSON = /\b(a person|a human|real person|someone real|talk to (someone|somebody|a)|speak to (someone|somebody|a)|call me|manager|mensch|mitarbeiter)\b|porozmawiać z|prawdziw\p{L}* osob/iu
const CONFIRMS = /\b(works again|working again|warm again|is fixed|it works|all good now|problem solved|funktioniert wieder)\b/i
/** The guest got in, e.g. the quick reply "Yes, I'm in" after the agent opened the door (package 17). */
const INSIDE = /^\s*yes,? i['’]?m in[\s.!]*$|\b(i['’]?m inside|i am inside|i['’]?m in now|i am in now|got in|bin drin)\b/i
/** The guest asks for another place to stay: a hotel, another flat, or money back instead (S01 13:30 and 17:10). */
const ANOTHER_PLACE = /\b(hotel|another (apartment|flat|place)|move (us|to)|want to move|money back|refund|umziehen|andere wohnung)\b/i
const ONLY_TONIGHT = /\b(tonight|for the night|heute nacht)\b/i
const HEATING = /\b(heat|heating|heater|radiator|boiler|hot water|cold shower|freezing|f\.?28|heizung|kalt)\b|ogrzewani|zimno|kaloryfer/iu
const CHILD = /\b(child|son|daughter|baby|kid|toddler|kind|sohn|tochter|syn|dziecko|córka)\b/iu
/** Live assist: on a call the guest says one room stays cold, or the heater is not enough. */
const COLD_ROOM = /\b(bedroom|heater only|one heater|second heater|schlafzimmer)\b|sypialni|grzejnik/iu
const AGAIN = /\b(again|came back|wieder|znowu|ponownie)\b/iu
const FRUSTRATED = /\b(honestly|just want|still|really|ehrlich|immer noch)\b|szczerze|nadal|naprawdę|\?\?|!!/iu
const GOODBYE = /\b(thank you|thanks|goodbye|bye|danke|tschüss)\b|dziękuję|do widzenia/iu
const DOOR = /\b(door|lock|keypad|code|locked out|still locked|can't get in|cannot get in|key box|tür|schloss)\b/i
const KEY_BOX = /\b(key ?box|the box|backup key|schlüssel)/i
const WIFI = /\b(wifi|wi-fi|wlan|internet|router)\b/i
/** Local questions Arbio's data does not answer: the agent looks them up (webLookup, package 9), with a query that holds no personal data. */
const LOCAL_INFO: [RegExp, string][] = [
  [/\b(pharmac\w*|apotheke|chemist|medicine)\b/i, 'pharmacy open now nearby'],
  [/\b(supermarket|supermarkt|grocer\w*|opening hours|shops? open)\b/i, 'supermarket opening hours today'],
]
const NO_RULE = /\b(dog|pet|cat|travel cot|baby cot|crib|high chair|parking|garage|bike)\b/i
const LATE_CHECK_OUT = /\b(late check[- ]?out|later check[- ]?out|check[- ]?out (later|late|at|until|by)|leave later|später auschecken)\b/i
const EXTEND = /\b(extend|extension|stay longer|(more|extra|another) (night|week)s?|länger bleiben|verlängern)\b/i
const YES = /^\s*(yes|yep|yeah|ok|okay|sure|please|book it|go ahead|ja|gerne)\b/i
/** A guest asks for somewhere to park their car (S05, S14); a guest asking for the parking money back is a compensation question. */
const PARKING = /\b(parking|park (a|the|my|our) (rental )?car|garage space|place to park|parkplatz|parcheggi\w*|posto auto)\b/i
const MONEY_BACK = /\b(money back|refund|zurück)\b|rimbors/i

const firstName = (context: AgentContext) => context.stay?.guestName.split(/\s+/)[0] ?? ''
const ruleId = (context: AgentContext, title: RegExp) => context.rules.find((r) => title.test(r.title))?.id

/** The next Monday at or after `date` (YYYY-MM-DD), as YYYY-MM-DD. */
function nextMonday(now: Date): string {
  const d = new Date(`${berlinDate(now)}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7))
  return d.toISOString().slice(0, 10)
}

/**
 * Several flats in one building without heating: the building's problem. The
 * emergency email to the building management, drafted in German for Property
 * Management to send (package 22).
 */
function emailBuildingManagement(context: AgentContext, text: string, units: string[]): ToolCall {
  const now = new Date(context.now)
  const day = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', weekday: 'short', day: '2-digit', month: '2-digit' }).format(now)
  const time = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }).format(now)
  const hotWater = /hot water|warm ?wasser|shower|dusche/i.test(text) || context.messages.some((m) => m.from === 'guest' && /hot water|warm ?wasser/i.test(m.text))
  return call('emailBuildingManagement', {
    problem: hotWater ? 'Keine Heizung und kein Warmwasser' : 'Keine Heizung',
    since: `${day}, spätestens seit ${time} Uhr`,
    found: `${units.length} Wohnungen im Haus melden keine Heizung (${units.join(', ')}). Unsere Kollegin vom Bereitschaftsdienst prüft die Heizung des Hauses.`,
    guests: 'In allen betroffenen Wohnungen wohnen gerade Gäste, bei winterlichen Temperaturen.',
  })
}

function heating(context: AgentContext, text: string, tools: ToolSpec[] = []): ToolCall[] {
  const stay = context.stay!
  const name = firstName(context)
  if (context.case && HEATING.test(context.case.title)) {
    const booked = context.jobs.find((j) => j.bookedFor)
    return [
      reply(
        booked
          ? `I am sorry it is still cold, ${name}. The technician is booked and we keep you posted here.`
          : `I am sorry it is still cold, ${name}. Our local team is arranging the technician right now; I will update you within 30 minutes.`,
      ),
    ]
  }
  const sameBuilding = context.nearby.filter((c) => HEATING.test(c.guestTitle))
  if (sameBuilding.length > 0) {
    return [
      call('openCase', { title: `No heating in ${stay.unitName}, same building as ${sameBuilding[0].unitName}`, guestTitle: 'Heating', urgency: 'high' }),
      ...(ruleId(context, /building emergency/i) ? [call('followRule', { ruleId: ruleId(context, /building emergency/i) })] : []),
      call('openJob', {
        kind: 'check',
        title: 'Check the heating for the whole building',
        details: `Several units without heating: ${[stay.unitName, ...sameBuilding.map((c) => c.unitName)].join(', ')}.`,
        scope: 'building',
        team: 'property_management',
        urgency: 'urgent',
        alsoForCaseIds: sameBuilding.map((c) => c.caseId),
        guestLine: 'We are checking the heating for the whole building.',
      }),
      ...(has(tools, 'emailBuildingManagement') ? [emailBuildingManagement(context, text, [stay.unitName, ...sameBuilding.map((c) => c.unitName)])] : []),
      reply(
        `I am sorry, ${name}. Other apartments in your building have no heating either, so our local team is checking the building's heating now. I will update you at least every 30 minutes.`,
      ),
    ]
  }
  const urgent = isUrgent(context, text)
  const opened = call('openCase', { title: `No heating in ${stay.unitName}`, guestTitle: 'Heating', urgency: urgent ? 'urgent' : 'high' })
  const workflow = workflowFor(context, /heating|hot water/i)
  if (workflow) return [opened, call('followWorkflow', { workflowId: workflow })]
  return [opened, ...(ruleId(context, /heating/i) ? [call('followRule', { ruleId: ruleId(context, /heating/i) })] : []), ...heatingRepair(context, text)]
}

const isUrgent = (context: AgentContext, text: string) => CHILD.test(text) || context.messages.some((m) => m.from === 'guest' && CHILD.test(m.text))

/** The live workflow whose topic or condition is about this, if the context offers one. */
const workflowFor = (context: AgentContext, about: RegExp) => context.workflows?.find((w) => about.test(`${w.topic} ${w.condition}`))?.id

/** A repair job for a heating technician, with today's and Monday's offers for Property Management, and the guest told. */
function heatingRepair(context: AgentContext, text: string): ToolCall[] {
  const stay = context.stay!
  const name = firstName(context)
  const urgent = isUrgent(context, text)
  const heatingTechnician = context.partners.find((p) => /heating/i.test(p.description))
  const now = new Date(context.now)
  const today = berlinDate(now)
  return [
    call('openJob', {
      kind: 'repair',
      title: `Heating technician for ${stay.unitName}`,
      details: `Guest reports no heating${urgent ? ', a small child is staying' : ''}. "${text}"`,
      scope: 'unit',
      team: 'property_management',
      urgency: urgent ? 'urgent' : 'high',
      ...(heatingTechnician ? { dispatchedToId: heatingTechnician.id } : {}),
      decisionOptions: [
        // Today 16:00 only while it is still ahead (the agent also falls back to this script when Gemini fails).
        ...(atBerlin(today, '16:00') > now
          ? [{ id: 'today', label: 'Today 16:00, weekend surcharge', costEur: 180, when: atBerlin(today, '16:00').toISOString(), needsOwnerConsent: false }]
          : []),
        { id: 'monday', label: 'Monday 08:00, normal rate', costEur: 95, when: atBerlin(nextMonday(now), '08:00').toISOString(), needsOwnerConsent: false },
      ],
      guestLine: 'We are booking a heating technician.',
    }),
    reply(
      `I am sorry, ${name}, that must be very uncomfortable. Please do not touch the boiler. We are booking a heating technician now and I will tell you the time as soon as we have it. If there is a spare electric heater in the apartment, please use it in the meantime.`,
    ),
  ]
}

function handToPerson(context: AgentContext): ToolCall[] {
  // Already handed over and nobody took the conversation yet: stay with the guest.
  if (context.case?.status === 'needs_you') {
    return [reply('A colleague from our guest team has your request and will write to you here. Until then I am still here: tell me if anything changes.')]
  }
  const opened = context.jobs.map((j) => `${j.title} (${j.status.replace('_', ' ')})`).join('; ')
  const note = [
    context.case ? `Case: ${context.case.title}.` : 'No case open yet.',
    opened ? `Jobs: ${opened}.` : 'No jobs open.',
    'The guest asked for a person.',
  ].join(' ')
  const booked = context.jobs.find((j) => j.bookedFor)
  return [
    ...(context.case ? [] : [call('openCase', { title: 'Guest asked for a person', guestTitle: 'Your request', urgency: 'medium' })]),
    reply('Of course. I am passing you to a colleague from our guest team, who will write to you here shortly.'),
    call('handToPerson', {
      reason: 'guest_asked',
      note,
      draft: `Hi ${firstName(context)}, this is your Arbio guest team. ${booked ? 'The technician is booked and on the way. ' : ''}How can I help?`,
    }),
  ]
}

const has = (tools: ToolSpec[], name: string) => tools.some((t) => t.name === name)

/** "until 13", "at 1 pm", "by 12:30" as HH:MM; null when the guest named no time. */
function timeIn(text: string): string | null {
  const m = text.match(/\b(?:until|till|at|by)\s+(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\b/i)
  if (!m) return null
  const hour = Number(m[1]) + (m[3]?.toLowerCase() === 'pm' && Number(m[1]) < 12 ? 12 : 0)
  return hour > 23 ? null : `${String(hour).padStart(2, '0')}:${m[2] ?? '00'}`
}

const COUNT: Record<string, number> = { a: 1, an: 1, one: 1, another: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 }

/** "until 2026-12-03", "two more nights", "one more week" as the new departure date; null when the guest named none. */
function departureIn(text: string, departureDate: string): string | null {
  const date = text.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0]
  if (date) return date
  const m = text.match(/\b(\d+|a|an|one|another|two|three|four|five|six|seven)\s+(?:more\s+|extra\s+)?(night|week)s?\b/i)
  if (!m) return null
  const nights = (COUNT[m[1].toLowerCase()] ?? Number(m[1])) * (m[2].toLowerCase() === 'week' ? 7 : 1)
  const d = new Date(`${departureDate}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + nights)
  return d.toISOString().slice(0, 10)
}

/**
 * Checking out later and staying longer: the stay-change tools check the
 * calendar, tell the guest what is possible and book once the guest says yes
 * to their offer ("Shall I book it?"). No person, no job.
 */
function stayChange(context: AgentContext, text: string, tools: ToolSpec[]): ToolCall[] | null {
  const offered = [...context.messages].reverse().find((m) => m.from === 'agent')?.text ?? ''
  if (YES.test(text) && /Shall I book it/.test(offered)) {
    const name = /check[- ]?out/i.test(offered) ? 'lateCheckOut' : 'extendStay'
    return has(tools, name) ? [call(name, { accept: true })] : null
  }
  if (LATE_CHECK_OUT.test(text) && has(tools, 'lateCheckOut')) {
    const until = timeIn(text)
    return [call('lateCheckOut', until ? { until } : {})]
  }
  if (EXTEND.test(text) && has(tools, 'extendStay') && context.stay) {
    const until = departureIn(text, context.stay.departureDate)
    return [call('extendStay', until ? { until } : {})]
  }
  return null
}

/**
 * A parking space: bookParking checks the parking calendar, tells the guest
 * the price or where else to park, and holds the space once the guest says
 * yes to its offer ("Shall I hold it?"). No person, no job.
 */
function parking(context: AgentContext, text: string, tools: ToolSpec[]): ToolCall[] | null {
  if (!has(tools, 'bookParking')) return null
  const offered = [...context.messages].reverse().find((m) => m.from === 'agent')?.text ?? ''
  if (YES.test(text) && /Shall I hold it/.test(offered)) return [call('bookParking', { accept: true })]
  return PARKING.test(text) && !MONEY_BACK.test(text) ? [call('bookParking')] : null
}

/**
 * The guest cannot get in: open the door remotely; if its lock does not
 * answer, unlockDoor goes on to the backup key or a person (Arbio's process 6).
 * The door tools tell the guest how it went; their rules decide what is allowed.
 */
function door(context: AgentContext, text: string): ToolCall[] {
  const which = /\b(gate|courtyard|hoftor|tor)\b/i.test(text)
    ? 'gate'
    : /\b(house door|building door|front door|front building|haustür|hauseingang)\b/i.test(text)
      ? 'house_door'
      : 'apartment_door'
  // "I found the box in the bike room. Which code?": the key was already offered.
  if (context.case && KEY_BOX.test(text)) return [call('giveBackupKey')]
  const workflow = workflowFor(context, /access|locked out|get in|door|lock/i)
  if (workflow) return [call('openCase', { title: 'Cannot get in', guestTitle: 'Getting in', urgency: 'urgent' }), call('followWorkflow', { workflowId: workflow })]
  return [
    call('openCase', { title: 'Cannot get in', guestTitle: 'Getting in', urgency: 'urgent' }),
    ...(ruleId(context, /locked out/i) ? [call('followRule', { ruleId: ruleId(context, /locked out/i) })] : []),
    call('unlockDoor', { door: which }),
  ]
}

const berlinTime = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

/**
 * Live assist: the guest is on a call with a colleague. The agent does not
 * talk to the guest; it notes what it noticed and which step of the rule the
 * case is on, proposes jobs for the colleague to open, and drafts one or two
 * sentences in English for the colleague to say.
 */
function callAssist(context: AgentContext, text: string): ToolCall[] {
  const name = firstName(context)
  const said = context.messages.filter((m) => m.from === 'guest').map((m) => m.text)
  const heatingCase = HEATING.test(text) || HEATING.test(context.case?.title ?? '')
  const tags = [
    ...(heatingCase ? ['Heating failure'] : []),
    ...(said.some((m) => CHILD.test(m)) || CHILD.test(text) ? ['Small child on site'] : []),
    ...(said.some((m) => HEATING.test(m) && AGAIN.test(m)) ? ['Repeat issue'] : []),
    ...(FRUSTRATED.test(text) ? ['Frustrated'] : []),
  ]
  const rule = context.rules.find((r) => r.id === context.case?.ruleId)
  const step = !rule ? undefined : COLD_ROOM.test(text) ? 6 : CHILD.test(text) ? 1 : context.jobs.length ? 5 : 2
  const booked = context.jobs.find((j) => j.bookedFor && !isClosed(j.status as JobStatus))
  const heaterOpen = context.jobs.some((j) => j.kind === 'bring_item' && !isClosed(j.status as JobStatus))
  const proposeHeater = heatingCase && COLD_ROOM.test(text) && !heaterOpen && context.stay
  const news = GOODBYE.test(text) && !FRUSTRATED.test(text)
    ? `Thank you, ${name}. I will write the technician's time in the app as soon as I have it, and you can always call us again.`
    : booked
      ? `Yes, ${name}: the technician is booked for ${berlinTime(booked.bookedFor!)} today, and we keep you posted until it is warm again.`
      : context.jobs.length
        ? `Yes, ${name}: a heating technician is being booked right now, and I will tell you the time within 30 minutes.`
        : `I am sorry, ${name}. Let me check what we can do right now.`
  return [
    call('assistCall', { tags, ...(step ? { step } : {}) }),
    ...(proposeHeater
      ? [
          call('openJob', {
            kind: 'bring_item',
            title: `Bring a second electric heater to ${context.stay!.unitName}`,
            details: 'The guest says one room stays cold with the spare heater. A small child is staying.',
            scope: 'reservation',
            team: 'property_management',
            urgency: 'high',
            guestLine: 'A colleague brings a second heater.',
          }),
        ]
      : []),
    reply(proposeHeater ? `${news} I am also sending a colleague with a second heater for the bedroom.` : news),
  ]
}

function guestMessage(context: AgentContext, text: string, tools: ToolSpec[]): ToolCall[] {
  const name = firstName(context)
  if (context.mode === 'draft' && context.trigger.kind === 'guest_message' && context.trigger.channel === 'voice' && has(tools, 'assistCall')) {
    return callAssist(context, text)
  }
  if (WANTS_PERSON.test(text)) return handToPerson(context)
  const change = stayChange(context, text, tools)
  if (change) return change
  const park = parking(context, text, tools)
  if (park) return park
  // Inside: the case's work stays open (the batteries, the backup key must go back), only the guest's part is done.
  if (INSIDE.test(text) && context.case) {
    const battery = context.jobs.some((j) => /lock batteries/i.test(j.title) && j.status !== 'done' && j.status !== 'cancelled')
    return [
      call('guestConfirmed'),
      reply(
        `Great, welcome, ${name}!${battery ? ' The lock battery is low, so a colleague will change it soon. You do not need to be there.' : ''} If the door ever sticks again, just write here.`,
      ),
    ]
  }
  if (CONFIRMS.test(text) && context.case) {
    return [
      call('guestConfirmed'),
      // Work nobody has started and no company was sent for is no longer needed: the agent closes it itself.
      ...context.jobs
        .filter((j) => j.status === 'to_do' && !j.heldBy && !j.dispatchedTo)
        .map((j) => call('updateJob', { jobId: j.id, change: 'close', report: 'The guest says it works again.' })),
      reply(`That is good to hear, ${name}. Thank you for letting us know!`),
    ]
  }
  if (ANOTHER_PLACE.test(text) && has(tools, 'findAnotherPlace')) {
    // A hotel for tonight is one night; "move or money back" is the rest of the stay. The tool tells the guest itself.
    const tonightOnly = ONLY_TONIGHT.test(text) && !/\b(move|money back|refund|apartment)\b/i.test(text)
    const ask = call('findAnotherPlace', { tonightOnly, why: text.slice(0, 500) })
    // While a colleague holds the conversation (or it waits for one) the tool is only suggested: draft the words for them.
    if (context.mode === 'draft') {
      return [ask, reply(`I am sorry, ${name}. I am asking our team for another place for you to stay. You will get one option on your request and decide yes or no.`)]
    }
    return [ask]
  }
  if (HEATING.test(text)) return heating(context, text, tools)
  if (DOOR.test(text) && has(tools, 'unlockDoor')) return door(context, text)
  if (DOOR.test(text)) {
    return [
      call('openCase', { title: 'Cannot get in', guestTitle: 'Getting in', urgency: 'urgent' }),
      ...(ruleId(context, /locked out/i) ? [call('followRule', { ruleId: ruleId(context, /locked out/i) })] : []),
      reply('I am sorry. Which door is it: the gate, the house door or the apartment door? And what does the keypad show? A colleague is looking at it with me.'),
      call('handToPerson', { reason: 'rule', note: 'Guest cannot get in. Remote unlock is not available to the agent yet.', draft: `Hi ${name}, we are on it. Which door is it?` }),
    ]
  }
  if (WIFI.test(text)) {
    return [
      call('openCase', { title: 'Wifi not working', guestTitle: 'Wifi', urgency: 'medium' }),
      ...(ruleId(context, /wifi/i) ? [call('followRule', { ruleId: ruleId(context, /wifi/i) })] : []),
      call('openJob', { kind: 'repair', title: `Wifi in ${context.stay?.unitName}`, scope: 'unit', team: 'property_management', urgency: 'medium', guestLine: 'We asked our local team to look at the wifi.' }),
      reply('I am sorry about the wifi. Please unplug the router for 30 seconds, wait until the lights are steady and connect again. If it still does not work, our local team will look at it, usually the next working day.'),
    ]
  }
  const local = LOCAL_INFO.find(([pattern]) => pattern.test(text))
  if (local) {
    return [
      ...(context.case ? [] : [call('openCase', { title: `Guest asks: ${local[1]}`, guestTitle: 'Your question', urgency: 'low' })]),
      reply(`Let me look that up for you, ${name}.`),
      call('webLookup', { query: local[1] }),
    ]
  }
  if (NO_RULE.test(text)) {
    const topic = text.match(NO_RULE)![0].toLowerCase()
    return [
      ...(context.case ? [] : [call('openCase', { title: `Guest asks about a ${topic}`, guestTitle: 'Your question', urgency: 'low' })]),
      reply('Good question. I am checking this with a colleague and will get back to you here.'),
      call('handToPerson', { reason: 'agent_unsure', note: `The guest asks about a ${topic}. No rule or workflow covers it.` }),
    ]
  }
  return [reply(context.case ? `Thank you, ${name}. I added this to your request.` : `Hello ${name}! How can I help with your stay?`)]
}

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const OFFER = /\b(today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b[^,.;]*?\bat (\d{1,2})[:.](\d{2})/gi

/** The day `word` (today, tomorrow or a weekday) means, seen from `now`, as YYYY-MM-DD in Berlin. */
function dayOf(word: string, now: Date): string {
  const d = new Date(`${berlinDate(now)}T12:00:00Z`)
  const w = word.toLowerCase()
  const ahead = w === 'today' ? 0 : w === 'tomorrow' ? 1 : (DAYS.indexOf(w) - d.getUTCDay() + 7) % 7 || 7
  d.setUTCDate(d.getUTCDate() + ahead)
  return d.toISOString().slice(0, 10)
}

/**
 * An outside company offers times for a job ("today at 16:00 with the weekend
 * surcharge, or Monday at 08:00 at the normal rate"): each time becomes an
 * option for Property Management, unless the job is decided or booked already.
 */
function partnerReport(context: AgentContext, trigger: Extract<AgentContext['trigger'], { kind: 'partner_report' }>): ToolCall[] {
  // The building management answered the emergency email: the guest hears when it should work again.
  const answer = readAnswer(trigger.text)
  if (answer) return [reply(guestLineFor(answer))]
  const job = context.jobs.find((j) => j.id === trigger.jobId)
  if (!job || job.status === 'done' || job.status === 'cancelled' || job.bookedFor || (job.status === 'waiting' && job.waitingFor !== 'decision')) return []
  const now = new Date(context.now)
  const parts = trigger.text.split(/,?\s+\bor\b\s+/i)
  const options = parts.flatMap((part) => {
    const [m] = [...part.matchAll(OFFER)]
    if (!m) return []
    const day = m[1].toLowerCase()
    const time = `${m[2].padStart(2, '0')}:${m[3]}`
    const when = atBerlin(dayOf(day, now), time)
    if (when <= now) return []
    const cost = part.match(/(\d+)\s*(?:EUR|€)/i)
    const note = /surcharge/i.test(part) ? ', weekend surcharge' : /normal rate/i.test(part) ? ', normal rate' : ''
    return [{ id: day, label: `${day[0].toUpperCase()}${day.slice(1)} ${time}${note}`, ...(cost ? { costEur: Number(cost[1]) } : {}), when: when.toISOString(), needsOwnerConsent: false }]
  })
  const unique = options.filter((o, i) => options.findIndex((p) => p.id === o.id) === i)
  return unique.length ? [call('offerDecision', { jobId: job.id, options: unique })] : []
}

/**
 * A job ran past its due time, or nobody took it: a job nobody has started is
 * raised to urgent (which texts the colleague on call at night), with the
 * reason. A job that is waiting, held or already urgent is left as it is.
 */
function jobTimer(context: AgentContext, trigger: Extract<AgentContext['trigger'], { kind: 'job_timer' }>): ToolCall[] {
  const job = context.jobs.find((j) => j.id === trigger.jobId)
  if (!job || job.status !== 'to_do' || job.heldBy || job.urgency === 'urgent') return []
  const reason = trigger.reason === 'not_taken' ? 'Nobody took it within 15 minutes' : 'It is overdue and nobody has started'
  return [call('updateJob', { jobId: job.id, change: 'urgency', urgency: 'urgent', reason })]
}

/** The guest's latest message, or what they wrote before on the booking channel. */
const lastGuestText = (context: AgentContext) => [...context.messages].reverse().find((m) => m.from === 'guest')?.text ?? ''

const RESET_TRIED = /\b(reset|again|f\.?\d{2}|error)\b/i

/**
 * Whether a plain-language condition holds, as far as keywords can tell: the
 * scripted agent's stand-in for the model's judgement on a branch or a wait.
 * Deterministic, for the conditions of the seeded workflows and ones like them.
 */
function holds(condition: string, context: AgentContext): boolean {
  const last = lastGuestText(context)
  if (/\b(whether|answers?|replies|writes back)\b/i.test(condition)) return true
  if (/\b(inside|got in|gets in)\b/i.test(condition)) return INSIDE.test(last)
  if (/\b(works? again|warm again|fixed|working)\b/i.test(condition)) return CONFIRMS.test(last)
  if (/\breset\b/i.test(condition)) return context.messages.some((m) => m.from === 'guest' && RESET_TRIED.test(m.text))
  return false
}

/** One workflow step: only that step's tools, and stepDone to say how it went. */
function workflowStep(context: AgentContext, step: NonNullable<AgentContext['step']>, tools: ToolSpec[]): ToolCall[] {
  const done = (worked: boolean) => call('stepDone', { outcome: worked ? 'worked' : 'failed' })
  switch (step.kind) {
    case 'ask_guest':
      return [reply(step.instructions)]
    case 'branch':
    case 'check_wait':
      return [done(holds(step.instructions, context))]
    case 'agent_decides': {
      const goal = step.instructions
      const calls = HEATING.test(goal) && context.stay ? heatingRepair(context, lastGuestText(context)) : []
      const allowed = calls.filter((c) => has(tools, c.name))
      return [...allowed, done(allowed.length > 0)]
    }
  }
}

export const scriptedModel: AgentModel = {
  name: 'scripted',
  async decide(context, tools) {
    const trigger = context.trigger
    if (context.step) return workflowStep(context, context.step, tools)
    switch (trigger.kind) {
      case 'workflow_timer':
        return []
      // Without a model the agent cannot read a colleague's words; it takes them into account next time Gemini decides.
      case 'colleague_instruction':
        return []
      case 'guest_message':
        return guestMessage(context, trigger.text, tools)
      case 'job_update':
        if (trigger.allJobsDone) return [reply(`${trigger.guestLine ?? 'Everything is done.'} Is everything working again?`)]
        return trigger.guestLine ? [reply(trigger.guestLine)] : []
      case 'partner_report':
        return partnerReport(context, trigger)
      case 'job_timer':
        return jobTimer(context, trigger)
      case 'device':
        if (trigger.report !== 'battery_critical' || !context.stay) return []
        if (has(tools, 'changeLockBatteries')) return [call('changeLockBatteries')]
        return [
          call('openJob', {
            kind: 'repair',
            title: `Change lock batteries (${trigger.batteryLevel ?? '?'}%) · ${context.stay.unitName}`,
            details: `${trigger.lockName} reports battery critical. Guest ${context.stay.guestName} arrives ${context.stay.arrivalDate}; must be done before arrival.`,
            scope: 'unit',
            team: 'property_management',
            urgency: 'urgent',
          }),
        ]
    }
  },
}
