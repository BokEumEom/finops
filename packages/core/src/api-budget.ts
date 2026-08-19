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
  /** Spend in the current window, not for the life of the process. */
  readonly spentUsd: number
  readonly requestCount: number
  readonly ceilingUsd: number
  readonly windowMs: number
}

export interface ApiBudgetOptions {
  /** Maximum spend, per window, before calls are refused. */
  readonly ceilingUsd: number
  readonly costPerRequestUsd: number
  /** Rolling window after which the counter resets. Defaults to 24 hours. */
  readonly windowMs?: number
  /** Injected so window rollover is testable without waiting a day. */
  readonly now?: () => number
}

export const COST_EXPLORER_REQUEST_USD = 0.01

/**
 * Default ceiling per instance, per window.
 *
 * Sized so a runaway render cannot spend meaningfully. Combined with the window
 * it also gives a figure worth quoting: an instance costs at most this much a
 * day in Cost Explorer requests.
 */
export const DEFAULT_BUDGET_CEILING_USD = 2

/**
 * Why the counter rolls instead of accumulating forever.
 *
 * It used to run for the lifetime of the process. On Vercel that is invisible —
 * instances recycle constantly, so the counter behaves as a per-render guard,
 * which is what it was designed as. In a container it is not: `lib/source.ts`
 * holds the source in a module singleton, so one long-lived ECS task reached the
 * ceiling once and then refused every live query until somebody noticed and
 * restarted it. Nothing logged, and the dashboard blamed the budget.
 *
 * ADR-0007 made the container a first-class target; "bounded blast radius" has
 * to mean the same thing on both hosts. A rolling window is the smallest change
 * that gets there, and it self-heals.
 */
export const DEFAULT_BUDGET_WINDOW_MS = 24 * 60 * 60 * 1000

function describeWindow(windowMs: number): string {
  const hours = windowMs / (60 * 60 * 1000)
  return Number.isInteger(hours) ? `${hours}h` : `${Math.round(windowMs / 60_000)}m`
}

export function createApiBudget(options: ApiBudgetOptions): ApiBudget {
  const windowMs = options.windowMs ?? DEFAULT_BUDGET_WINDOW_MS
  const now = options.now ?? Date.now
  const window = describeWindow(windowMs)

  let requestCount = 0
  let windowStart = now()

  /** Drop the counter once the window has elapsed. Cheap, and never scheduled. */
  function roll(): void {
    const elapsed = now() - windowStart
    if (elapsed >= windowMs) {
      requestCount = 0
      windowStart = now()
    }
  }

  return {
    charge(requests: number, operation: string) {
      roll()
      const projected = (requestCount + requests) * options.costPerRequestUsd
      if (projected > options.ceilingUsd) {
        throw new ProviderError(
          'budget_exceeded',
          `Refusing "${operation}": it would take this instance's billable API spend to ` +
            `$${projected.toFixed(2)}, past the $${options.ceilingUsd.toFixed(2)} ceiling ` +
            `for the current ${window} window. The window resets on its own; to raise the ` +
            'ceiling set FINOPS_API_BUDGET_USD, or narrow the date range or group by fewer dimensions.',
        )
      }
      requestCount += requests
    },

    canAfford(requests: number) {
      roll()
      return (requestCount + requests) * options.costPerRequestUsd <= options.ceilingUsd
    },

    get spentUsd() {
      roll()
      return requestCount * options.costPerRequestUsd
    },
    get requestCount() {
      roll()
      return requestCount
    },
    get ceilingUsd() {
      return options.ceilingUsd
    },
    get windowMs() {
      return windowMs
    },
  }
}

/**
 * Scope and durability, stated plainly.
 *
 * This counter lives in one process. Each instance gets its own, so it bounds a
 * single instance's spend per window — it does not enforce a cap across a fleet.
 * N tasks can cost N times one task. Doing better needs shared state, which
 * means a durable store, and is deferred until there is real usage to size it
 * against.
 *
 * The layer that actually keeps the bill down is caching: a cached answer costs
 * nothing, so the budget guard is a backstop for cache misses rather than the
 * primary control. See `lib/cache-ttl.ts` for why a closed billing period is
 * cached far longer than an open one.
 */
export function budgetFromEnv(env: Record<string, string | undefined> = {}): ApiBudget {
  const configured = Number(env['FINOPS_API_BUDGET_USD'])
  return createApiBudget({
    ceilingUsd: Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_BUDGET_CEILING_USD,
    costPerRequestUsd: COST_EXPLORER_REQUEST_USD,
  })
}
