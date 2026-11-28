// Time in the management app: Arbio works on Berlin time. Pure, no React.

const MINUTE = 60_000

/** "18:12", Berlin time. */
export function clockTime(at: Date | string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }).format(new Date(at))
}

/** "Sat 28.11. 18:12", Berlin time, for times that may not be today. */
export function dayTime(at: Date | string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', weekday: 'short', day: '2-digit', month: '2-digit' }).formatToParts(new Date(at))
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('weekday')} ${get('day')}.${get('month')}. ${clockTime(at)}`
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
export function dueLabel(due: Date | string, now: Date): string {
  const ms = new Date(due).getTime() - now.getTime()
  if (Math.abs(ms) < MINUTE) return 'due now'
  return ms > 0 ? `due in ${span(ms)}` : `${span(-ms)} overdue`
}
