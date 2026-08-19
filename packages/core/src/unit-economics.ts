import type { DateRange, Grain } from '@finops/focus'

/**
 * Cost per unit of business output.
 *
 * The metric this whole tool exists to make possible, and the one practitioners
 * report actually changes engineering behaviour. "Cut 10%" is a number somebody
 * else decided; "each order costs $1.50 to serve, up from $1.00" is a fact about
 * the system, and engineers argue with facts about systems.
 *
 * It is also the only figure here that survives growth. Absolute spend rising
 * 55% in a month invites "we grew, of course it did" and the conversation ends.
 * Cost per order rising 50% over the same month says growth does not account for
 * it — the two statements come from the same two numbers and lead opposite ways.
 *
 * @see https://techblog.woowahan.com/22855/
 */

/**
 * How a metric combines across the days of a period.
 *
 * There is no way to infer this from the values, and getting it wrong is not
 * subtle: summing a stock counts the same user once per day and reports a cost
 * per user roughly thirty times too low, on a chart that looks entirely normal.
 */
export type MetricAggregation =
  /** A flow — orders, requests, GB transferred. Days add up. */
  | 'sum'
  /** A stock — active users, provisioned seats. Days are the same population. */
  | 'average'

export interface BusinessMetricPoint {
  /** The day this value describes, `YYYY-MM-DD`. */
  readonly date: string
  readonly value: number
}

export interface BusinessMetric {
  readonly id: string
  readonly label: string
  /** Singular noun, so a view can render "cost per order" without a lookup. */
  readonly unit: string
  readonly aggregation: MetricAggregation
  readonly points: readonly BusinessMetricPoint[]
}

export interface PeriodCost {
  readonly period: string
  readonly cost: number
}

export interface UnitEconomicsPeriod {
  readonly period: string
  readonly cost: number
  /** Business volume for the period, combined per the metric's aggregation. */
  readonly volume: number
  /** Undefined when volume is zero or absent — never `Infinity`, never `0`. */
  readonly costPerUnit?: number
  /** Ratio against the previous period's cost per unit. */
  readonly changeFromPrevious?: number
  /** True when the metric covers fewer days than the period does. */
  readonly partial: boolean
  readonly coveredDays: number
  readonly expectedDays: number
}

export interface UnitEconomicsReport {
  readonly metric: BusinessMetric
  readonly periods: readonly UnitEconomicsPeriod[]
  /**
   * The most recent period with full metric coverage and a usable ratio.
   *
   * Headline figures read from here rather than from the last period, because
   * the last one is usually still filling in.
   */
  readonly latestComplete?: UnitEconomicsPeriod
}

const DAY_MS = 86_400_000

/** The period a date belongs to at a given grain. */
function periodOf(date: string, grain: Grain): string {
  return grain === 'monthly' ? date.slice(0, 7) : date
}

/** Days in `[start, end)` that fall inside the given period. */
function daysInPeriod(period: string, grain: Grain, range: DateRange): number {
  if (grain === 'daily') return 1

  const rangeStart = Date.parse(`${range.start}T00:00:00Z`)
  const rangeEnd = Date.parse(`${range.end}T00:00:00Z`)

  const [year, month] = period.split('-').map(Number)
  if (!year || !month) return 0

  const monthStart = Date.UTC(year, month - 1, 1)
  const monthEnd = Date.UTC(year, month, 1)

  // Clip to the requested range. A range starting on the 16th means June has
  // fifteen days in scope, and a metric covering exactly those is complete —
  // measuring against the calendar month would flag every range that does not
  // begin on the 1st.
  const from = Math.max(monthStart, rangeStart)
  const to = Math.min(monthEnd, rangeEnd)

  return to > from ? Math.round((to - from) / DAY_MS) : 0
}

export interface UnitEconomicsOptions {
  readonly grain: Grain
  readonly range: DateRange
}

/**
 * Join cost to business volume, period by period.
 *
 * Coverage is checked rather than assumed. Business metrics almost always lag
 * cost — an orders export lands weekly while the bill updates daily — so a month
 * holding a full month of spend and two-thirds of its orders divides one by the
 * other and reports a 50% efficiency collapse that never happened. Nothing
 * errors and the chart looks fine, which is what makes it worse than showing
 * nothing. Short periods are marked and kept out of the headline.
 */
export function unitEconomics(
  costs: readonly PeriodCost[],
  metric: BusinessMetric,
  options: UnitEconomicsOptions,
): UnitEconomicsReport {
  const { grain, range } = options
  const rangeStart = Date.parse(`${range.start}T00:00:00Z`)
  const rangeEnd = Date.parse(`${range.end}T00:00:00Z`)

  const totals = new Map<string, { sum: number; days: Set<string> }>()

  for (const point of metric.points) {
    const at = Date.parse(`${point.date}T00:00:00Z`)
    if (Number.isNaN(at) || at < rangeStart || at >= rangeEnd) continue

    const period = periodOf(point.date, grain)
    const acc = totals.get(period) ?? { sum: 0, days: new Set<string>() }
    acc.sum += point.value
    // A set, not a counter: a duplicated row in the source file must not read as
    // extra coverage.
    acc.days.add(point.date)
    totals.set(period, acc)
  }

  const ordered = [...costs].sort((a, b) => a.period.localeCompare(b.period))

  const periods = ordered.map((entry, index): UnitEconomicsPeriod => {
    const acc = totals.get(entry.period)
    const coveredDays = acc?.days.size ?? 0
    const expectedDays = daysInPeriod(entry.period, grain, range)

    const volume =
      acc === undefined
        ? 0
        : metric.aggregation === 'average' && coveredDays > 0
          ? acc.sum / coveredDays
          : acc.sum

    const costPerUnit = volume > 0 ? entry.cost / volume : undefined

    const previousPeriod = index > 0 ? ordered[index - 1]?.period : undefined
    const previousPerUnit =
      previousPeriod !== undefined ? perUnitOf(previousPeriod) : undefined

    return {
      period: entry.period,
      cost: entry.cost,
      volume,
      ...(costPerUnit !== undefined ? { costPerUnit } : {}),
      ...(costPerUnit !== undefined && previousPerUnit !== undefined && previousPerUnit > 0
        ? { changeFromPrevious: (costPerUnit - previousPerUnit) / previousPerUnit }
        : {}),
      partial: coveredDays < expectedDays,
      coveredDays,
      expectedDays,
    }
  })

  /** Cost per unit for a period, recomputed rather than threaded through. */
  function perUnitOf(period: string): number | undefined {
    const cost = ordered.find((c) => c.period === period)?.cost
    const acc = totals.get(period)
    if (cost === undefined || acc === undefined) return undefined

    const days = acc.days.size
    const volume = metric.aggregation === 'average' && days > 0 ? acc.sum / days : acc.sum
    return volume > 0 ? cost / volume : undefined
  }

  const complete = periods.filter((p) => !p.partial && p.costPerUnit !== undefined)

  return {
    metric,
    periods,
    ...(complete.length > 0 ? { latestComplete: complete[complete.length - 1] } : {}),
  }
}
