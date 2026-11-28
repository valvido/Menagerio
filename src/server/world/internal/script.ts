// The "what can still happen" rows of Arbio's situations S01 and S02
// (data/SITUATIONS.md), as events the world player can send. Rows that start
// with "If" in the data only happen when their condition holds at play time.

export type Situation = 'S01' | 'S02'

/** Whether a row's "If …" holds, asked of the database when it is its turn. */
export type Condition =
  /** A job matching the row's `about.job` serves the guest's open case. */
  | 'job_open'
  /** …and it is booked for the day the row plays. */
  | 'job_booked_that_day'
  /** …and Property Management asked the owner for consent. */
  | 'owner_asked'
  /** The guest got the backup key code. */
  | 'backup_key_given'
  /** The guest got in: a door opened remotely, or the backup key. */
  | 'guest_got_in'
  /** Nobody helped the guest yet: no door opened, no backup key. */
  | 'guest_still_stuck'
  /** A colleague answered the guest's call (Live assist) and it is not over. */
  | 'call_live'

export type Happening =
  | { kind: 'device'; lockId: string; report: 'battery_critical' | 'code_used' | 'unreachable' }
  /** A guest writes in the app, or talks by voice (Talk to Arbio, or a call with a colleague). */
  | { kind: 'guest'; reservationId: string; text: string; channel?: 'chat' | 'voice' }
  | {
      kind: 'partner'
      personId: string
      from: string
      channel: 'phone' | 'sms' | 'email'
      text: string
      /** The case of this reservation, and the job serving it whose title matches `job`, if given. */
      about: { reservationId: string; job?: string }
    }

export type WorldRow = { id: string; situation: Situation; at: string; what: string; happen: Happening; onlyIf?: Condition }

const ANNA = 'rsv-3eeb36b503f1'
const DANIEL = 'rsv-198d6c3f0eda'
const KOWALCZYK = 'b70fe5232d0d2703da973a5d'
const LINDENHOF_OWNER = '7744564f62565b04b93a2314'
const STUDIO_11_LOCK = 'sml-a8eb8ee4c426'
const LINDENHOF_GATE = 'sml-66f47d830895'
const FRONT_BUILDING_DOOR = 'sml-32265bcdf9fd'

/** Berlin time on the snapshot weekend: Sat 28 or Sun 29 Nov, or Mon 30 Nov. */
/**
 * Anna's call in S01 (Live assist, package 15): she talks Polish. Each line
 * with its English, so the demo translates without a model too (the
 * phrasebook in src/server/language).
 */
export const ANNA_CALL = {
  asks: { said: 'Halo? Chciałabym porozmawiać z kimś z obsługi, z prawdziwą osobą.', english: 'Hello? I would like to talk to someone from your team, a real person.' },
  cold: {
    said: 'Ogrzewanie nadal nie działa, a nasz syn ma katar. W sypialni pod dachem jest bardzo zimno, grzejnik grzeje tylko salon.',
    english: 'The heating still does not work and our son has a runny nose. The bedroom under the roof is very cold, the heater only warms the living room.',
  },
  coming: { said: 'Szczerze mówiąc, chcę tylko wiedzieć, że ktoś naprawdę przyjedzie.', english: 'Honestly, I just want to know that someone is really coming.' },
  thanks: { said: 'Dobrze, dziękuję. Do widzenia.', english: 'All right, thank you. Goodbye.' },
} as const

/** Anna's call as phrases for the language seam's phrasebook. */
export const SCRIPTED_PHRASES = Object.values(ANNA_CALL).map((line) => ({ language: 'pl', ...line }))

const sat = (time: string) => `2026-11-28T${time}:00+01:00`
const sun = (time: string) => `2026-11-29T${time}:00+01:00`
const mon = (time: string) => `2026-11-30T${time}:00+01:00`

export const SCRIPT: WorldRow[] = [
  // S01 · The heating stops on a cold Saturday
  { id: 'S01-1020-anna', situation: 'S01', at: sat('10:20'), what: 'Anna: any news?', happen: { kind: 'guest', reservationId: ANNA, text: 'Any news? It is getting colder. The heater only warms the living room.' } },
  {
    id: 'S01-1140-kowalczyk',
    situation: 'S01',
    at: sat('11:40'),
    what: 'Haustechnik Kowalczyk calls back',
    onlyIf: 'job_open',
    happen: {
      kind: 'partner',
      personId: KOWALCZYK,
      from: 'Haustechnik Kowalczyk',
      channel: 'phone',
      text: 'We can come today at 16:00 with the weekend surcharge (180 EUR call out plus hours), or Monday at 08:00 at the normal rate.',
      about: { reservationId: ANNA, job: 'technician|heating' },
    },
  },
  {
    id: 'S01-1210-owner',
    situation: 'S01',
    at: sat('12:10'),
    what: 'Owner: out of office',
    onlyIf: 'owner_asked',
    happen: {
      kind: 'partner',
      personId: LINDENHOF_OWNER,
      from: 'Lindenhof Grundbesitz GmbH',
      channel: 'email',
      text: 'Automatic reply: out of office until Monday 30 November.',
      about: { reservationId: ANNA, job: 'technician|heating' },
    },
  },
  { id: 'S01-1330-anna', situation: 'S01', at: sat('13:30'), what: 'Anna: can you book a hotel?', happen: { kind: 'guest', reservationId: ANNA, text: 'Our son has a runny nose now. Can you book us a hotel for tonight? We would pay later if you do not.' } },
  // Anna calls (Talk to Arbio) and asks for a person: the call rings in Live assist. Answer it there, then play her next lines.
  { id: 'S01-1405-anna-calls', situation: 'S01', at: sat('14:05'), what: 'Anna calls and asks for a person', happen: { kind: 'guest', reservationId: ANNA, text: ANNA_CALL.asks.said, channel: 'voice' } },
  { id: 'S01-1406-anna-call', situation: 'S01', at: sat('14:06'), what: 'Anna on the call: the bedroom is very cold', onlyIf: 'call_live', happen: { kind: 'guest', reservationId: ANNA, text: ANNA_CALL.cold.said, channel: 'voice' } },
  { id: 'S01-1407-anna-call', situation: 'S01', at: sat('14:07'), what: 'Anna on the call: is someone really coming?', onlyIf: 'call_live', happen: { kind: 'guest', reservationId: ANNA, text: ANNA_CALL.coming.said, channel: 'voice' } },
  { id: 'S01-1409-anna-call', situation: 'S01', at: sat('14:09'), what: 'Anna on the call: thank you, goodbye', onlyIf: 'call_live', happen: { kind: 'guest', reservationId: ANNA, text: ANNA_CALL.thanks.said, channel: 'voice' } },
  {
    id: 'S01-1645-technician',
    situation: 'S01',
    at: sat('16:45'),
    what: 'Technician: part arrives Monday',
    onlyIf: 'job_booked_that_day',
    happen: {
      kind: 'partner',
      personId: KOWALCZYK,
      from: 'Haustechnik Kowalczyk',
      channel: 'sms',
      text: 'The ignition electrode is broken this time, the part arrives on Monday. No safe temporary fix.',
      about: { reservationId: ANNA, job: 'technician|heating' },
    },
  },
  { id: 'S01-1710-anna', situation: 'S01', at: sat('17:10'), what: 'Anna: move or money back', happen: { kind: 'guest', reservationId: ANNA, text: 'So we will be cold until Monday?? We want to move to another apartment or get money back.' } },
  {
    id: 'S01-mon-0915-owner',
    situation: 'S01',
    at: mon('09:15'),
    what: 'Owner wants to talk about the boiler',
    onlyIf: 'owner_asked',
    happen: {
      kind: 'partner',
      personId: LINDENHOF_OWNER,
      from: 'Lindenhof Grundbesitz GmbH',
      channel: 'email',
      text: 'Frau Weiß wants to talk about the boiler offer by phone first.',
      about: { reservationId: ANNA, job: 'technician|heating' },
    },
  },

  // S02 · A late arrival at the studio
  { id: 'S02-1830-battery', situation: 'S02', at: sat('18:30'), what: 'Lindenhof 11 lock: battery critical (5%)', happen: { kind: 'device', lockId: STUDIO_11_LOCK, report: 'battery_critical' } },
  { id: 'S02-2210-daniel', situation: 'S02', at: sat('22:10'), what: 'Daniel: flight delayed', happen: { kind: 'guest', reservationId: DANIEL, text: 'Flight delayed, I will be there around 23:40.' } },
  { id: 'S02-2341-gate', situation: 'S02', at: sat('23:41'), what: 'Courtyard gate opened with Daniel\'s code', happen: { kind: 'device', lockId: LINDENHOF_GATE, report: 'code_used' } },
  { id: 'S02-2344-house-door', situation: 'S02', at: sat('23:44'), what: 'Front building door opened with Daniel\'s code', happen: { kind: 'device', lockId: FRONT_BUILDING_DOOR, report: 'code_used' } },
  { id: 'S02-2346-unreachable', situation: 'S02', at: sat('23:46'), what: 'Lindenhof 11 keypad: code entered, lock not reachable', happen: { kind: 'device', lockId: STUDIO_11_LOCK, report: 'unreachable' } },
  {
    id: 'S02-2347-daniel',
    situation: 'S02',
    at: sat('23:47'),
    what: 'Daniel: the apartment door does not open',
    happen: { kind: 'guest', reservationId: DANIEL, text: 'The door of the apartment does not open. The keypad blinks red. I am standing in the staircase with my suitcase.' },
  },
  { id: 'S02-2358-daniel', situation: 'S02', at: sat('23:58'), what: 'Daniel: phone at 8%', onlyIf: 'guest_still_stuck', happen: { kind: 'guest', reservationId: DANIEL, text: 'Hello?? My phone has 8% battery.' } },
  { id: 'S02-0015-daniel', situation: 'S02', at: sun('00:15'), what: 'Daniel: which code for the key box?', onlyIf: 'backup_key_given', happen: { kind: 'guest', reservationId: DANIEL, text: 'I found the box in the bike room. Which code?' } },
  { id: 'S02-0040-daniel', situation: 'S02', at: sun('00:40'), what: 'Daniel: cold, no hot water', onlyIf: 'guest_got_in', happen: { kind: 'guest', reservationId: DANIEL, text: 'It is very cold in here and the shower has no hot water.' } },
]
