import { ProviderError } from './provider/types'

/**
 * A hard ceiling on billable API calls.
 *
 * Cost Explorer charges $0.01 per *paginated* request, so a wide query that
 * pages twenty times costs twenty cents, and a dashboard that fans out on every
 * page load costs more than the waste it finds. That failure is quiet: nothing
 * errors, the bill just arrives next month.
 *
 * This makes it loud instead. The guard refuses the call and names the reason,
 * which is a far better outcome than an accurate chart nobody agreed to pay for.
 */
export interface ApiBudget {
  /** Record billable requests. Throws once the ceiling is passed. */
  charge(requests: number, operation: string): void
  /** Reserve capacity without spending it, so a caller can degrade gracefully. */
  canAfford(requests: number): boolean
  readonly spentUsd: number
  readonly requestCount: number
  readonly ceilingUsd: number
}

export interface ApiBudgetOptions {
  /** Maximum spend before calls are refused. */
  readonly ceilingUsd: number
  readonly costPerRequestUsd: number
}

export const COST_EXPLORER_REQUEST_USD = 0.01

/**
 * Default ceiling per process instance.
 *
 * Sized so a single runaway render cannot spend meaningfully, not so it caps
 * monthly spend — see the note on durability below.
 */
export const DEFAULT_BUDGET_CEILING_USD = 2

export function createApiBudget(options: ApiBudgetOptions): ApiBudget {
  let requestCount = 0

  return {
    charge(requests: number, operation: string) {
      const projected = (requestCount + requests) * options.costPerRequestUsd
      if (projected > options.ceilingUsd) {
        throw new ProviderError(
          'budget_exceeded',
          `Refusing "${operation}": it would take this instance's billable API spend to ` +
            `$${projected.toFixed(2)}, past the $${options.ceilingUsd.toFixed(2)} ceiling. ` +
            'Narrow the date range, group by fewer dimensions, or raise FINOPS_API_BUDGET_USD.',
        )
      }
      requestCount += requests
    },

    canAfford(requests: number) {
      return (requestCount + requests) * options.costPerRequestUsd <= options.ceilingUsd
    },

    get spentUsd() {
      return requestCount * options.costPerRequestUsd
    },
    get requestCount() {
      return requestCount
    },
    get ceilingUsd() {
      return options.ceilingUsd
    },
  }
}

/**
 * Scope and durability, stated plainly.
 *
 * This counter lives in one process. On a serverless platform each function
 * instance gets its own, so it bounds a single instance's blast radius — it does
 * not enforce a monthly cap across a fleet. Doing that needs shared state, which
 * means the durable cache or a database, and is deferred until there is real
 * usage to size it against.
 *
 * The layer that actually keeps the bill down is caching: a cached answer costs
 * nothing, so the budget guard is a backstop for cache misses rather than the
 * primary control.
 */
export function budgetFromEnv(env: Record<string, string | undefined> = {}): ApiBudget {
  const configured = Number(env['FINOPS_API_BUDGET_USD'])
  return createApiBudget({
    ceilingUsd: Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_BUDGET_CEILING_USD,
    costPerRequestUsd: COST_EXPLORER_REQUEST_USD,
  })
}
