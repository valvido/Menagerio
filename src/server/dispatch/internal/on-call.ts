// Who is on call, and how to reach them. Arbio keeps this as free text in the
// people directory ("On call Sat 28.11. and Sun 29.11.", "On call this
// weekend: Sophie"), so the rules read that text.

export type Contact = { type: string; value: string }

export type Member = {
  id: string
  name: string
  description: string
  availability: string
  contacts: Contact[]
}

const ON_CALL = /\b(on call|on duty|night phone|bereitschaft)\b/i
const NOT_REACHABLE = /\bnot reachable\b/i
/** "On call this weekend: Sophie" names someone else. */
const NAMES_SOMEONE = /\bon call\b[^:]*:\s*(\p{L}+)/iu

/** The colleague a member's availability names ("On call this weekend: Sophie"), when that name is in the team. */
function namedBy(member: Member, members: Member[]): Member | null {
  const named = member.availability.match(NAMES_SOMEONE)?.[1]
  if (!named) return null
  return members.find((other) => other.name.split(/\s+/)[0].toLowerCase() === named.toLowerCase()) ?? null
}

/**
 * The colleague on call among a team's members: the one another member names
 * ("On call this weekend: Sophie"), else the first whose availability or
 * description says they are on call and who is not marked not reachable. A
 * member who names a colleague is not on call themselves; "On call: weekends"
 * names nobody, so it counts as their own.
 * Null when the directory names nobody.
 */
export function onCallOf(members: Member[]): Member | null {
  for (const m of members) {
    const named = namedBy(m, members)
    if (named) return named
  }
  return members.find((m) => !NOT_REACHABLE.test(m.availability) && ON_CALL.test(`${m.availability} ${m.description}`)) ?? null
}

/** A phone number in E.164 ("+49 171 39200 55" → "+491713920055"), or null when it is not one. */
export function toE164(phone: string): string | null {
  const compact = phone.replace(/[\s()./-]/g, '').replace(/^00/, '+')
  return /^\+[1-9][0-9]{6,14}$/.test(compact) ? compact : null
}

/** How to reach a colleague: SMS to their phone, else email, else not at all. */
export function addressOf(member: Member): { channel: 'sms' | 'email'; to: string } | null {
  for (const c of member.contacts) {
    const phone = c.type === 'phone' ? toE164(c.value) : null
    if (phone) return { channel: 'sms', to: phone }
  }
  const email = member.contacts.find((c) => c.type === 'email' && /^[^\s@]+@[^\s@]+$/.test(c.value))
  return email ? { channel: 'email', to: email.value } : null
}

/**
 * Whether Property Management's office is closed at `at` (Mon to Fri 08:00 to
 * 18:00, Berlin time): only then does an urgent job go to the colleague on call.
 */
export function officeClosed(at: Date): boolean {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', weekday: 'short', hour: '2-digit', hourCycle: 'h23' }).formatToParts(at)
  const weekday = parts.find((p) => p.type === 'weekday')!.value
  const hour = Number(parts.find((p) => p.type === 'hour')!.value)
  return weekday === 'Sat' || weekday === 'Sun' || hour < 8 || hour >= 18
}
