/** UTC date helpers. Billing periods are calendar days in UTC; local time never enters. */

export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

export function parseIsoDate(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`)
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000)
}

/** First day of the month containing `date`. */
export function startOfMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1))
}

/** First day of the month after the one containing `date`. */
export function startOfNextMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1))
}

/** `YYYY-MM` — the billing period key. */
export function monthKey(date: Date): string {
  return toIsoDate(date).slice(0, 7)
}

/** Whole months between two dates, fractional part discarded. */
export function monthsBetween(from: Date, to: Date): number {
  return (
    (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth())
  )
}

export function eachDay(start: Date, end: Date): Date[] {
  const days: Date[] = []
  for (let d = start; d < end; d = addDays(d, 1)) days.push(d)
  return days
}

/** 0 = Sunday. */
export function dayOfWeek(date: Date): number {
  return date.getUTCDay()
}
