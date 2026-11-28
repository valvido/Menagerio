// Guests' personal data never leaves for the web. The agent is told not to put
// it in a query; this removes what slips through anyway.

const PATTERNS: RegExp[] = [
  /[\w.+-]+@[\w-]+(\.[\w-]+)+/g, // email addresses
  /\bHM[A-Z0-9]{6,}\b/gi, // Airbnb booking codes
  /\bDIR-[\w-]+\b/gi, // direct booking codes
  /\+?\d[\d\s()/.-]{6,}\d/g, // phone numbers and long digit runs (Booking.com codes are ten digits)
  /\b(rsv|unit|bld|prp)-[0-9a-f]{6,}\b/gi, // our record ids
  /\b[CJ]-\d+\b/g, // case and job ids
]

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The query without personal data: emails, phone numbers, booking codes, our
 * record ids, and each of `names` (e.g. the guest's first and last name),
 * matched as whole words in any case. Null when nothing worth searching is left.
 */
export function scrubQuery(query: string, names: string[] = []): string | null {
  let out = query
  for (const pattern of PATTERNS) out = out.replace(pattern, ' ')
  const words = names.flatMap((n) => n.split(/\s+/)).filter((w) => w.length >= 2)
  for (const word of words) out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(word)}(?![\\p{L}\\p{N}])`, 'giu'), ' ')
  out = out.replace(/\s+/g, ' ').replace(/\s+([,.?!])/g, '$1').trim()
  return /[\p{L}]{3,}/u.test(out) ? out : null
}
