import type { BusinessMetric } from '@finops/core'

/**
 * Assembling the numbers a digest needs, and refusing the ones it should not use.
 *
 * Kept pure and separate from the route so the coverage rule below is testable
 * without a fetch, an env var, or a webhook.
 */

export interface Range {
  readonly start: string
  /** Exclusive. */
  readonly end: string
}

const DAY_MS = 86_400_000

export function daysBetween(range: Range): number {
  const from = Date.parse(`${range.start}T00:00:00Z`)
  const to = Date.parse(`${range.end}T00:00:00Z`)
  if (Number.isNaN(from) || Number.isNaN(to) || to <= from) return 0
  return Math.round((to - from) / DAY_MS)
}

/** The window of equal length immediately before this one. */
export function precedingRange(range: Range): Range {
  const days = daysBetween(range)
  const start = Date.parse(`${range.start}T00:00:00Z`)
  return {
    start: new Date(start - days * DAY_MS).toISOString().slice(0, 10),
    end: range.start,
  }
}

export interface VolumeInRange {
  readonly volume: number
  readonly coveredDays: number
  readonly expectedDays: number
  /** False when the metric does not cover every day of the range. */
  readonly complete: boolean
}

/**
 * Business volume over a range, with the coverage check that makes it safe.
 *
 * Same rule the unit-economics screen holds, applied to an arbitrary range
 * rather than a calendar period: a digest that divides a full week of spend by
 * four days of orders reports an efficiency collapse that did not happen, and a
 * message is worse than a screen for this because nobody can click into it to
 * see why. An incomplete range yields `complete: false` and the caller drops the
 * unit line entirely.
 */
export function volumeInRange(metric: BusinessMetric, range: Range): VolumeInRange {
  const days = new Set<string>()
  let sum = 0

  for (const point of metric.points) {
    if (point.date < range.start || point.date >= range.end) continue
    sum += point.value
    // A set, not a counter: a duplicated row must not read as extra coverage.
    days.add(point.date)
  }

  const expectedDays = daysBetween(range)
  const coveredDays = days.size
  const volume = metric.aggregation === 'average' && coveredDays > 0 ? sum / coveredDays : sum

  return {
    volume,
    coveredDays,
    expectedDays,
    complete: expectedDays > 0 && coveredDays >= expectedDays,
  }
}

export type DigestPeriodId = 'last-week' | 'last-month'

export interface LabelledRange {
  readonly range: Range
  readonly label: string
}

/** The end is exclusive, so a label has to name the last day actually covered. */
function labelFor(range: Range): string {
  const lastDay = Date.parse(`${range.end}T00:00:00Z`) - DAY_MS
  return `${range.start} → ${iso(lastDay)}`
}

/**
 * The range a named period refers to, and what it should be compared against.
 *
 * Both end at a boundary that has already passed. A digest covering a period
 * still in progress compares a partial window against a whole one, which is the
 * defect the change page shipped once — a default range ending today headlined a
 * 46.9% collapse against a month that was eighteen days old.
 *
 * **Each period defines its own comparison, because "the N days before" is not
 * always the right one.** Months are not all the same length: the 31 days before
 * July is one day of May plus all of June, which is a window nobody has a name
 * for and which nobody would recognise in a report. A month is compared against
 * a month; a rolling week against the rolling week before it.
 */
export function resolveDigestPeriod(
  id: DigestPeriodId,
  now: Date,
): LabelledRange & { readonly comparison: LabelledRange } {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())

  if (id === 'last-month') {
    const thisMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
    const lastMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)
    const monthBefore = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1)

    return {
      range: { start: iso(lastMonth), end: iso(thisMonth) },
      label: iso(lastMonth).slice(0, 7),
      comparison: {
        range: { start: iso(monthBefore), end: iso(lastMonth) },
        label: iso(monthBefore).slice(0, 7),
      },
    }
  }

  // The seven whole days ending yesterday. Today is excluded because billing
  // data for it is still landing.
  const range = { start: iso(today - 7 * DAY_MS), end: iso(today) }
  const comparison = precedingRange(range)

  return { range, label: labelFor(range), comparison: { range: comparison, label: labelFor(comparison) } }
}

function iso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}
