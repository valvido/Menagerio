// Berlin wall-clock time. Arbio's units are all on Berlin time (Vienna shares it).

const ZONE = 'Europe/Berlin'

/** The offset of Berlin from UTC at a moment, in minutes (60 in winter, 120 in summer). */
function offsetMinutes(at: Date): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, timeZoneName: 'longOffset' })
    .formatToParts(at)
    .find((p) => p.type === 'timeZoneName')?.value
  const match = name?.match(/GMT([+-])(\d{2}):(\d{2})/)
  if (!match) return 0
  return (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]))
}

/** The calendar date (YYYY-MM-DD) in Berlin at a moment. */
export function berlinDate(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
}

/** The moment it is `time` (HH:MM) in Berlin on `date` (YYYY-MM-DD). */
export function atBerlin(date: string, time: string): Date {
  const naive = new Date(`${date}T${time}:00Z`)
  return new Date(naive.getTime() - offsetMinutes(naive) * 60_000)
}

const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** "today at 16:00", "tomorrow at 08:00", "on Monday 30 November at 08:00", as the guest reads it. */
export function whenForGuest(at: Date, now: Date): string {
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' }).format(at)
  const day = berlinDate(at)
  const today = berlinDate(now)
  if (day === today) return `today at ${time}`
  if (day === addDays(today, 1)) return `tomorrow at ${time}`
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, weekday: 'long', day: 'numeric', month: 'long' }).format(at)
  return `on ${date.replace(',', '')} at ${time}`
}
