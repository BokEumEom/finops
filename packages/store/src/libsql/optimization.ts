import type { Client } from '@libsql/client'
import type {
  ImplementationEffort,
  Optimization,
  OptimizationAction,
  OptimizationReport,
} from '@finops/core'
import { num, str } from './client'

/**
 * Workload recommendations for the seeded estate.
 *
 * Derived from the charge rows rather than invented beside them, for the reason
 * the commitment inventory had to be: a recommendation naming a resource that
 * does not appear anywhere else in the demo is a figure with no way to check it,
 * and every screen here is supposed to reconcile against the others.
 *
 * So the resources are real rows from the dataset, and the recommendation
 * attached to each is chosen deterministically from its id. The savings are a
 * share of what that resource actually costs.
 */

/** Enough to fill the screen without pretending the estate is entirely waste. */
const CANDIDATE_LIMIT = 40

interface Shape {
  readonly action: OptimizationAction
  readonly effort: ImplementationEffort
  readonly restartNeeded: boolean
  readonly rollbackPossible: boolean
  /** Share of the resource's monthly cost this action would save. */
  readonly savingsRate: number
  readonly current: (type: string) => string
  readonly recommended: (type: string) => string
}

/**
 * The shapes real estates are full of, in rough order of how often they appear.
 *
 * `Delete` is unattached storage — paid for, attached to nothing, and the one
 * recommendation nobody argues with. `MigrateToGraviton` sits at the other end:
 * the largest saving and the one that needs a release.
 */
const SHAPES: readonly Shape[] = [
  {
    action: 'Delete',
    effort: 'VeryLow',
    restartNeeded: false,
    rollbackPossible: true,
    savingsRate: 1,
    current: (t) => `${t}, unattached for 30 days`,
    recommended: () => 'Delete after snapshot',
  },
  {
    action: 'Stop',
    effort: 'Low',
    restartNeeded: false,
    rollbackPossible: true,
    savingsRate: 0.92,
    current: (t) => `${t}, no connections for 14 days`,
    recommended: () => 'Stop',
  },
  {
    action: 'Rightsize',
    effort: 'Low',
    restartNeeded: true,
    rollbackPossible: true,
    savingsRate: 0.45,
    current: (t) => `${t}, peak utilisation 11%`,
    recommended: (t) => `${t}, one size down`,
  },
  {
    action: 'ScaleIn',
    effort: 'Medium',
    restartNeeded: false,
    rollbackPossible: true,
    savingsRate: 0.3,
    current: (t) => `${t}, minimum capacity never reached`,
    recommended: () => 'Reduce minimum capacity',
  },
  {
    action: 'Upgrade',
    effort: 'Medium',
    restartNeeded: true,
    rollbackPossible: true,
    savingsRate: 0.18,
    current: (t) => `${t}, previous generation`,
    recommended: (t) => `${t}, current generation`,
  },
  {
    action: 'MigrateToGraviton',
    effort: 'VeryHigh',
    restartNeeded: true,
    // A rebuild on a different architecture is not something you undo on a
    // Friday, which is why it never reaches the quick-wins list.
    rollbackPossible: false,
    savingsRate: 0.22,
    current: (t) => `${t}, x86`,
    recommended: (t) => `${t}, Graviton`,
  },
]

/** Stable per resource id, so the demo does not reshuffle between page loads. */
function hash(value: string): number {
  let h = 2166136261
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

export async function queryOptimizations(client: Client): Promise<OptimizationReport> {
  // The last 30 days of the dataset, so "monthly saving" means what it says.
  const result = await client.execute({
    sql: `
      SELECT resource_id,
             MAX(resource_type)   AS resource_type,
             MAX(sub_account_id)  AS sub_account_id,
             MAX(region_id)       AS region_id,
             SUM(effective_cost)  AS cost
      FROM focus_charge
      WHERE charge_category = 'Usage'
        AND charge_period_start >= (SELECT DATE(MAX(charge_period_start), '-30 day') FROM focus_charge)
      GROUP BY resource_id
      HAVING cost > 1
      ORDER BY cost DESC
      LIMIT ?
    `,
    args: [CANDIDATE_LIMIT],
  })

  const optimizations: Optimization[] = result.rows.map((row) => {
    const resourceId = str(row['resource_id'])
    const resourceType = str(row['resource_type'])
    const cost = num(row['cost'])
    const shape = SHAPES[hash(resourceId) % SHAPES.length] as Shape

    return {
      id: `seed-${hash(resourceId)}`,
      accountId: str(row['sub_account_id']),
      region: str(row['region_id']),
      resourceId,
      resourceType,
      action: shape.action,
      currentSummary: shape.current(resourceType),
      recommendedSummary: shape.recommended(resourceType),
      monthlySavings: Math.round(cost * shape.savingsRate * 100) / 100,
      monthlyCost: Math.round(cost * 100) / 100,
      savingsRate: shape.savingsRate,
      effort: shape.effort,
      restartNeeded: shape.restartNeeded,
      rollbackPossible: shape.rollbackPossible,
      lookbackDays: 14,
    }
  })

  return {
    optimizations: optimizations.sort((a, b) => b.monthlySavings - a.monthlySavings),
    currency: 'USD',
  }
}
