// How the guest's stay reads on screen. Pure: no React, no I/O. Times are
// shown in Berlin, where every Arbio apartment is.
import type { GuestStay } from '../../../domain/stay.ts'

const TZ = 'Europe/Berlin'
const fmt = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, ...options })
const DAY = fmt({ weekday: 'short', day: 'numeric', month: 'short' })
const TIME = fmt({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const DATE_KEY = fmt({ year: 'numeric', month: '2-digit', day: '2-digit' })

/** "Sat 28 Nov" */
export const dayLabel = (iso: string) => DAY.format(new Date(iso))
/** "15:00" */
export const timeLabel = (iso: string) => TIME.format(new Date(iso))

const sameDay = (a: string, b: string) => DATE_KEY.format(new Date(a)) === DATE_KEY.format(new Date(b))

/** "today, 15:00", "tomorrow, 15:00" or "Sat 28 Nov, 15:00", seen from `now`. */
export function whenLabel(iso: string, now: string): string {
  if (sameDay(iso, now)) return `today, ${timeLabel(iso)}`
  if (sameDay(iso, new Date(Date.parse(now) + 86_400_000).toISOString())) return `tomorrow, ${timeLabel(iso)}`
  return `${dayLabel(iso)}, ${timeLabel(iso)}`
}

/** "Sat 28 Nov – Tue 1 Dec" */
export const datesLabel = (stay: GuestStay) => `${dayLabel(stay.checkInAt)} – ${dayLabel(stay.checkOutAt)}`

/** The line on the photo: where the stay is at. */
export function phaseLabel(stay: GuestStay): string {
  if (stay.phase === 'before') return `Check-in ${whenLabel(stay.checkInAt, stay.asOf)}`
  if (stay.phase === 'after') return 'Checked out · thanks for staying'
  return `Night ${stay.night} of ${stay.nights}`
}

/** The one code for every door, when the stay has one personal code; otherwise null. */
export function sharedCode(stay: GuestStay): string | null {
  const codes = new Set(stay.checkInSteps.filter((s) => s.takesCode).map((s) => s.code))
  const [only] = [...codes]
  return codes.size === 1 && only ? only : null
}

/**
 * When the stay should be loaded again because something changes on its own:
 * the codes appear at check-in and go at check-out. Null when nothing is due
 * within a day (the screen reloads when it becomes visible anyway).
 */
export function nextChangeAt(stay: GuestStay): string | null {
  const now = Date.parse(stay.asOf)
  const due = [stay.codes.validFrom, stay.codes.validUntil, stay.checkInAt, stay.checkOutAt]
    .filter((t): t is string => t !== null)
    .map((t) => Date.parse(t))
    .filter((t) => t > now && t - now <= 86_400_000)
  return due.length ? new Date(Math.min(...due)).toISOString() : null
}
