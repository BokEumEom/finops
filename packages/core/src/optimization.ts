/**
 * Waste, and what it would take to stop paying for it.
 *
 * The half of FinOps optimization this project did not have. Commitments (M4)
 * are *rate* optimization — paying less for what you run. This is *workload*
 * optimization — running less. Most estates have more recoverable spend here
 * than in any commitment, and until now the tool surfaced none of it.
 *
 * **Commitment purchases are deliberately excluded**, even though the provider
 * returns them alongside the rest. They already have a screen, and a reader who
 * adds "the commitments page says $X" to "the optimization page says $Y" would
 * be double-counting the same dollars. Two screens reporting one saving is worse
 * than one screen reporting it.
 */

/**
 * What to do about a resource.
 *
 * `Delete` and `Stop` are unambiguous waste — something is being paid for and
 * used by nothing. The rest are judgement calls about capacity, which is why
 * effort and reversibility are carried alongside every one of them.
 */
export type OptimizationAction =
  | 'Delete'
  | 'Stop'
  | 'Rightsize'
  | 'ScaleIn'
  | 'Upgrade'
  | 'MigrateToGraviton'

export type ImplementationEffort = 'VeryLow' | 'Low' | 'Medium' | 'High' | 'VeryHigh'

export interface Optimization {
  readonly id: string
  readonly accountId: string
  readonly region: string
  readonly resourceId: string
  readonly resourceType: string
  readonly action: OptimizationAction
  /** What is running now, in the provider's words. */
  readonly currentSummary?: string
  readonly recommendedSummary?: string
  readonly monthlySavings: number
  readonly monthlyCost: number
  readonly savingsRate?: number
  readonly effort: ImplementationEffort
  readonly restartNeeded: boolean
  readonly rollbackPossible: boolean
  /** How much history the recommendation was drawn from. */
  readonly lookbackDays?: number
}

export interface ActionSummary {
  readonly action: OptimizationAction
  readonly count: number
  readonly monthlySavings: number
}

export interface OptimizationSummary {
  readonly totalMonthlySavings: number
  readonly byAction: readonly ActionSummary[]
  /** Distinct resources, which is smaller than the recommendation count. */
  readonly resourceCount: number
}

export interface OptimizationReport {
  readonly optimizations: readonly Optimization[]
  readonly currency: string
  /**
   * Set when the provider could not answer.
   *
   * Cost Optimization Hub needs an explicit opt-in, so "no recommendations" and
   * "never switched on" look identical from the outside — and the second reads
   * as a clean bill of health, which is the more expensive misreading.
   */
  readonly unavailable?: string
}

/** Efforts a team can absorb without planning work around them. */
export const QUICK_WIN_EFFORTS: readonly ImplementationEffort[] = ['VeryLow', 'Low']

const EFFORT_ORDER: Record<ImplementationEffort, number> = {
  VeryLow: 0,
  Low: 1,
  Medium: 2,
  High: 3,
  VeryHigh: 4,
}

export function summarizeOptimizations(
  optimizations: readonly Optimization[],
): OptimizationSummary {
  const byAction = new Map<OptimizationAction, { count: number; monthlySavings: number }>()

  for (const item of optimizations) {
    const acc = byAction.get(item.action) ?? { count: 0, monthlySavings: 0 }
    acc.count += 1
    acc.monthlySavings += item.monthlySavings
    byAction.set(item.action, acc)
  }

  return {
    totalMonthlySavings: optimizations.reduce((sum, o) => sum + o.monthlySavings, 0),
    byAction: [...byAction.entries()]
      .map(([action, acc]) => ({ action, ...acc }))
      .sort((a, b) => b.monthlySavings - a.monthlySavings),
    // One resource can carry several recommendations. Counting rows would
    // overstate how much of the estate is actually affected.
    resourceCount: new Set(optimizations.map((o) => o.resourceId)).size,
  }
}

/**
 * The ones that can be done this week.
 *
 * Sorting the whole list by savings puts a VeryHigh-effort architecture
 * migration at the top — the single recommendation least likely to be acted on —
 * and a list whose first item nobody takes is a list nobody reads twice.
 *
 * **Effort is the filter, not the sort.** Ranking by effort tier first put a $10
 * VeryLow item above a $5,000 Low one, which is not what "quick wins" means to
 * anyone holding a week. Everything past the filter is already quick; among
 * quick things, rank by what they are worth.
 *
 * Irreversible changes are excluded regardless of effort. Deleting a volume that
 * turns out to have been needed is a different kind of afternoon from resizing an
 * instance back, and "quick" should not have to mean "brave".
 */
export function quickWins(
  optimizations: readonly Optimization[],
  limit = 10,
): readonly Optimization[] {
  return optimizations
    .filter((o) => QUICK_WIN_EFFORTS.includes(o.effort) && o.rollbackPossible)
    .sort((a, b) => b.monthlySavings - a.monthlySavings || EFFORT_ORDER[a.effort] - EFFORT_ORDER[b.effort])
    .slice(0, limit)
}
