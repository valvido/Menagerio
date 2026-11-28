// The "Can't get in?" chat's script: what the agent asks next and when to ask
// the server. Pure, so the order of questions and the retries are testable.
// The server decides who someone is; this only collects what it needs.

export type Step =
  | 'problem'
  | 'last_name'
  | 'booking_code'
  | 'contact'
  /** Waiting for the server: nothing to type. */
  | 'waiting'
  | 'signed_in'
  | 'handed_to_person'

export type Intake = {
  step: Step
  problem: string
  lastName: string
  bookingCode: string
  contact: string
  /** How often booking code and last name did not match. */
  misses: number
  /** The step to go back to when the server could not be reached. */
  before: Step
}

/** What to send to the server (POST /api/help). With a contact it goes to a person; without, it is a sign-in check. */
export type Ask = { problem: string; lastName?: string; bookingCode?: string; contact?: string }

/** One turn: the new state, what the agent says, and maybe what to send. */
export type Turn = { intake: Intake; say: string[]; send: Ask | null }

export type ServerAnswer =
  | { status: 'signed_in' }
  | { status: 'handed_to_person'; caseId: string }
  /** refused: the server turned this request down; failed: it could not be reached. Both: send again. */
  | { status: 'not_found' | 'too_many_attempts' | 'refused' | 'failed' }

/** Two misses, then a person checks by hand. */
export const MAX_MISSES = 2

/** The most the server takes of each answer (POST /api/help): longer answers are cut, never refused. */
export const MAX_LENGTH = { problem: 2000, lastName: 100, bookingCode: 64, contact: 200 } as const
const cut = (text: string, field: keyof typeof MAX_LENGTH) => text.slice(0, MAX_LENGTH[field]).trim()

const BOOKING_CODE = [
  /\bHM[A-Z0-9]{8}\b/i, // Airbnb
  /\b\d{10}\b/, // Booking.com
  /\bDIR[-\s]?\d{3,}\b/i, // direct
  /\b[A-Z]{2,4}-\d{3,}\b/i, // e.g. BER-88213
]
const NO_CODE = /\b(no|don['’]?t|do not|lost|can['’]?t find|cannot find|not sure|without|none|nicht|kein)\b/i
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/
const PHONE = /\+?\d[\d\s()/-]{5,}\d/
const NAME_PREFIX = /^(my (last |family |sur)?name is|last name is|surname is|it['’]?s|it is|i['’]?m|i am|name:)\s+/i

/** A booking code anywhere in what they wrote, or null. */
export function findBookingCode(text: string): string | null {
  for (const pattern of BOOKING_CODE) {
    const found = text.match(pattern)
    if (found) return found[0].toUpperCase()
  }
  return null
}

/** A phone number or email in what they wrote, or null. */
export function findContact(text: string): string | null {
  return text.match(EMAIL)?.[0] ?? text.match(PHONE)?.[0]?.trim() ?? null
}

/** "My name is Okafor." becomes "Okafor". */
export function cleanName(text: string): string {
  return text.trim().replace(NAME_PREFIX, '').replace(/[.!?]+$/, '').trim()
}

const ASK_NAME = 'What’s the last name on the booking?'
const ASK_CODE = 'And your booking code? It’s in your confirmation email: HM… on Airbnb, ten digits on Booking.com. No code at hand? Just say so.'
const ASK_CONTACT = 'What phone number or email can a colleague reach you at?'

const turn = (intake: Intake, say: string[], send: Ask | null = null): Turn => ({ intake, say, send })

/** Sends booking code and last name to the server to check. */
const check = (intake: Intake): Turn =>
  turn({ ...intake, step: 'waiting', before: 'booking_code' }, ['One moment, I’m looking up your booking…'], {
    problem: intake.problem,
    lastName: intake.lastName,
    bookingCode: intake.bookingCode,
  })

export function start(): Turn {
  return turn(
    { step: 'problem', problem: '', lastName: '', bookingCode: '', contact: '', misses: 0, before: 'problem' },
    ['Hi, I’m here to help, no sign-in needed. What’s going on?'],
  )
}

/** The person wrote `text`. */
export function answer(intake: Intake, text: string): Turn {
  const said = text.trim()
  if (!said) return turn(intake, [])
  switch (intake.step) {
    case 'problem': {
      const bookingCode = findBookingCode(said) ?? ''
      return turn({ ...intake, step: 'last_name', problem: cut(said, 'problem'), bookingCode }, [
        'I’m sorry about that. Let’s sort it out together.',
        `First I need to find your booking. ${ASK_NAME}`,
      ])
    }
    case 'last_name': {
      const next = { ...intake, lastName: cut(cleanName(said), 'lastName') }
      if (next.bookingCode) return check(next)
      return turn({ ...next, step: 'booking_code' }, [ASK_CODE])
    }
    case 'booking_code': {
      const bookingCode = findBookingCode(said)
      if (!bookingCode && NO_CODE.test(said)) {
        return turn({ ...intake, step: 'contact' }, ['No problem, a colleague can find your booking by hand.', ASK_CONTACT])
      }
      return check({ ...intake, bookingCode: bookingCode ?? cut(said, 'bookingCode') })
    }
    case 'contact': {
      const contact = findContact(said)
      if (!contact) return turn(intake, ['I couldn’t spot a phone number or email in that. Could you send one?'])
      const next = { ...intake, contact: cut(contact, 'contact'), step: 'waiting' as const, before: 'contact' as const }
      return turn(next, ['Thanks, passing this to our team now…'], {
        problem: intake.problem,
        ...(intake.lastName ? { lastName: intake.lastName } : {}),
        ...(intake.bookingCode ? { bookingCode: intake.bookingCode } : {}),
        contact: next.contact,
      })
    }
    case 'waiting':
    case 'signed_in':
    case 'handed_to_person':
      return turn(intake, [])
  }
}

/** The server answered what `answer` sent. */
export function answerFromServer(intake: Intake, result: ServerAnswer): Turn {
  switch (result.status) {
    case 'signed_in':
      return turn({ ...intake, step: 'signed_in' }, ['Found you. You’re signed in, and I’m already on your request. Opening your chat…'])
    case 'handed_to_person':
      return turn({ ...intake, step: 'handed_to_person' }, [
        `Done. Your request ${result.caseId} is with our team, and a colleague will reach you at ${intake.contact} shortly.`,
        'We’re here 24/7. If you’re locked out at night, stay somewhere safe and keep your phone close.',
      ])
    case 'not_found': {
      const misses = intake.misses + 1
      if (misses >= MAX_MISSES) {
        return turn({ ...intake, misses, step: 'contact' }, ['I still can’t find a current booking with those details. A colleague will sort it out with you.', ASK_CONTACT])
      }
      return turn({ ...intake, misses, step: 'last_name', lastName: '', bookingCode: '' }, [
        'I couldn’t find a current booking with that code and last name. Let’s try once more, exactly as in your confirmation email.',
        ASK_NAME,
      ])
    }
    case 'too_many_attempts':
      return turn({ ...intake, step: 'contact' }, ['That was a few tries. Let’s have a colleague check it by hand.', ASK_CONTACT])
    case 'refused':
    case 'failed':
      return turn({ ...intake, step: intake.before }, ['Something went wrong on our side. Please send that again.'])
  }
}
