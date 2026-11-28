// Time on the admin dashboard: Arbio works on Berlin time. Pure, no React.

const HOUR = 3_600_000
const MINUTE = 60_000

/** Minutes Berlin is ahead of UTC at a moment (60 in winter, 120 in summer). */
function berlinOffsetMinutes(at: Date): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', timeZoneName: 'shortOffset' })
    .formatToParts(at)
    .find((p) => p.type === 'timeZoneName')?.value
  const match = name?.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/)
  if (!match) return 0
  const minutes = Number(match[2]) * 60 + Number(match[3] ?? 0)
  return match[1] === '-' ? -minutes : minutes
}

/** The moment it is `hour`:00 in Berlin on the Berlin calendar day of `at`. */
export function berlinTimeOnDay(at: Date, hour: number): Date {
  const local = new Date(at.getTime() + berlinOffsetMinutes(at) * MINUTE)
  const wall = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hour)
  // The offset at the target time, so a day that changes clocks still lands on the hour.
  return new Date(wall - berlinOffsetMinutes(new Date(wall - berlinOffsetMinutes(at) * MINUTE)) * MINUTE)
}

/** "18:12", Berlin time. */
export function clockTime(at: Date | string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }).format(new Date(at))
}

/** "Saturday 28 Nov · 18:12", Berlin time. */
export function dayAndTime(at: Date): string {
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', weekday: 'long', day: 'numeric', month: 'short' })
    .format(at)
    .replace(',', '')
  return `${day} · ${clockTime(at)}`
}

/** How long, in words: "40 min", "2 h", "2 h 15 min", "3 days". */
function span(ms: number): string {
  const minutes = Math.round(ms / MINUTE)
  if (minutes < 60) return `${minutes} min`
  if (minutes < 48 * 60) {
    const h = Math.floor(minutes / 60)
    const m = minutes % 60
    return m ? `${h} h ${m} min` : `${h} h`
  }
  return `${Math.round(minutes / (24 * 60))} days`
}

/** Relative to now: "due in 40 min", "due now", or "12 min overdue". */
export function dueLabel(due: Date, now: Date): string {
  const ms = due.getTime() - now.getTime()
  if (Math.abs(ms) < MINUTE) return 'due now'
  return ms > 0 ? `due in ${span(ms)}` : `${span(-ms)} overdue`
}

/** How long ago: "just now", "12 min ago", "3 h ago". */
export function ago(at: Date | string, now: Date): string {
  const ms = now.getTime() - new Date(at).getTime()
  if (ms < MINUTE) return 'just now'
  return `${span(ms)} ago`
}

export { HOUR, MINUTE }
