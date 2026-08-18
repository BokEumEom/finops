/**
 * Why the total moved.
 *
 * The distinguishing property is that the parts **add up**. A ranked list of
 * movers says RDS rose $1,025; it does not say whether that explains the bill.
 * Everything here reconciles: opening + contributions + residual = closing, to
 * the cent, the same invariant the allocation engine holds for unallocated cost.
 *
 * That constraint is what makes the number arguable in a review. A decomposition
 * that does not sum to the delta invites the response "so where did the rest go",
 * and there is no good answer to that.
 */

export interface PeriodTotal {
  readonly period: string
  readonly cost: number
}

export interface PeriodChange {
  readonly period: string
  readonly current: number
  readonly previous?: number
  /** Ratio against the previous period. Undefined for the first period. */
  readonly change?: number
  readonly absoluteChange?: number
}

/**
 * Period-over-period change for a series of totals.
 *
 * A previous period of zero yields `undefined` rather than `Infinity`: "up
 * infinity percent" is not a fact anybody can act on, and a new service starting
 * is better read as an absolute number.
 */
export function periodChanges(totals: readonly PeriodTotal[]): readonly PeriodChange[] {
  const ordered = [...totals].sort((a, b) => a.period.localeCompare(b.period))

  return ordered.map((entry, index) => {
    const previous = index > 0 ? ordered[index - 1]?.cost : undefined
    if (previous === undefined) return { period: entry.period, current: entry.cost }

    const absoluteChange = entry.cost - previous
    return {
      period: entry.period,
      current: entry.cost,
      previous,
      absoluteChange,
      ...(previous > 0 ? { change: absoluteChange / previous } : {}),
    }
  })
}

export interface Contribution {
  readonly key: string
  readonly current: number
  readonly previous: number
  readonly change: number
  /** Share of the *total movement*, not of the total cost. */
  readonly shareOfChange: number
}

export interface ChangeBreakdown {
  readonly previousPeriod?: string
  readonly currentPeriod: string
  readonly previousTotal: number
  readonly currentTotal: number
  readonly absoluteChange: number
  /** Every contributor, largest movement first. Sums to `absoluteChange`. */
  readonly contributions: readonly Contribution[]
  readonly increases: readonly Contribution[]
  readonly decreases: readonly Contribution[]
}

/** Below this, a movement is noise and is folded rather than listed. */
const MATERIAL_CHANGE = 0.005

/**
 * Attribute a period-over-period change to the things that caused it.
 *
 * Both sides of the comparison contribute keys: a service that disappeared
 * moved the bill just as much as one that appeared, and taking keys only from
 * the current period would silently drop every decommission.
 */
export function explainChange(
  previous: ReadonlyMap<string, number>,
  current: ReadonlyMap<string, number>,
  options: { readonly previousPeriod?: string; readonly currentPeriod: string },
): ChangeBreakdown {
  const keys = new Set([...previous.keys(), ...current.keys()])

  const contributionsRaw = [...keys].map((key) => {
    const before = previous.get(key) ?? 0
    const after = current.get(key) ?? 0
    return { key, previous: before, current: after, change: after - before }
  })

  const previousTotal = [...previous.values()].reduce((sum, v) => sum + v, 0)
  const currentTotal = [...current.values()].reduce((sum, v) => sum + v, 0)
  const absoluteChange = currentTotal - previousTotal

  // Share of the movement, not of the total. A service that is 2% of the bill
  // can be 80% of the reason it went up, and that is the actionable number.
  const movement = contributionsRaw.reduce((sum, c) => sum + Math.abs(c.change), 0)

  const contributions = contributionsRaw
    .map((c) => ({ ...c, shareOfChange: movement > 0 ? Math.abs(c.change) / movement : 0 }))
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))

  return {
    ...(options.previousPeriod ? { previousPeriod: options.previousPeriod } : {}),
    currentPeriod: options.currentPeriod,
    previousTotal,
    currentTotal,
    absoluteChange,
    contributions,
    increases: contributions.filter((c) => c.change > MATERIAL_CHANGE),
    decreases: contributions
      .filter((c) => c.change < -MATERIAL_CHANGE)
      .sort((a, b) => a.change - b.change),
  }
}

/**
 * The `limit` largest movements, with everything else folded into one step.
 *
 * The fold is not cosmetic. A waterfall whose bars stop short of the closing
 * total is arithmetic nobody can check, so the tail keeps its own labelled step
 * however small it is.
 */
export function foldContributions(
  contributions: readonly Contribution[],
  limit: number,
): { readonly kept: readonly Contribution[]; readonly foldedChange: number; readonly foldedCount: number } {
  if (contributions.length <= limit) {
    return { kept: contributions, foldedChange: 0, foldedCount: 0 }
  }

  const kept = contributions.slice(0, limit)
  const folded = contributions.slice(limit)

  return {
    kept,
    foldedChange: folded.reduce((sum, c) => sum + c.change, 0),
    foldedCount: folded.length,
  }
}
