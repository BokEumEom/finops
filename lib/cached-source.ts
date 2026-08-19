import 'server-only'
import { unstable_cache } from 'next/cache'
import type { CostColumn, DateRange, DimensionColumn, FocusQuery, Grain } from '@finops/focus'
import type { CostSource } from '@finops/core'
import { EDGE_TTL_SECONDS, OPEN_TTL_SECONDS, ttlForRangeEnd } from './cache-ttl'

/**
 * The layer that makes calling the API directly affordable.
 *
 * Cost Explorer charges $0.01 per paginated request. The Overview alone asks
 * about nine questions, so an uncached dashboard costs roughly nine cents per
 * page view — around $135/month for a team of ten checking it a few times a day,
 * which is more than most of the waste it would find. A cached answer costs
 * nothing, and billing data that updates a few times a day does not reward
 * asking more often than that.
 *
 * This is also why milestone 2 needs no database. A cache is not a database: it
 * is allowed to be empty, it never has to be correct, and losing it costs a few
 * cents rather than history. A database earns its place only for the questions
 * Cost Explorer cannot answer at all — resource-level detail beyond 14 days,
 * pivots deeper than two dimensions — which is milestone 3's problem.
 *
 * How long each answer is kept depends on how settled the period is, not on one
 * flat number: see `cache-ttl.ts`. A closed month cannot change, and re-asking
 * about it on a three-hour cycle was the single largest avoidable line in the
 * Cost Explorer bill.
 */

/**
 * Anomalies are the reason to look at all, so they get the tightest window.
 * Everything range-scoped is tiered instead — see `cache-ttl.ts`.
 */
const ANOMALY_TTL_SECONDS = EDGE_TTL_SECONDS

/** Budgets are not range-scoped and track the current month. */
const BUDGET_TTL_SECONDS = OPEN_TTL_SECONDS

function key(...parts: unknown[]): string[] {
  return parts.map((part) => (typeof part === 'string' ? part : JSON.stringify(part)))
}

/**
 * Wrap a live source in Next's data cache.
 *
 * Not applied to the seeded store: reading a local SQLite file costs nothing, so
 * caching it would add staleness and a serialization round-trip in exchange for
 * nothing at all.
 */
export function withCache(source: CostSource, namespace: string): CostSource {
  /**
   * The currency the provider last reported.
   *
   * `getMeta` makes no billable call and so cannot ask AWS what currency an
   * account bills in — it used to answer USD unconditionally, and every screen
   * formats with whatever it says. Observing it here rather than inside the
   * source means a cache *hit* updates it too, which matters because a warm
   * cache is the normal state and the source would otherwise never be reached.
   */
  let observedCurrency: string | undefined

  const cache = <A extends unknown[], R>(
    name: string,
    fn: (...args: A) => Promise<R>,
    revalidate: (...args: A) => number,
  ) =>
    (...args: A): Promise<R> =>
      unstable_cache(() => fn(...args), key(namespace, name, ...args), {
        revalidate: revalidate(...args),
        tags: [`finops:${namespace}`, `finops:${namespace}:${name}`],
      })()

  const fixed = (seconds: number) => () => seconds

  const cachedQueryCosts = cache(
    'queryCosts',
    (q: FocusQuery) => source.queryCosts(q),
    (q: FocusQuery) => ttlForRangeEnd(q.range.end),
  )

  return {
    async queryCosts(query: FocusQuery) {
      const result = await cachedQueryCosts(query)
      observedCurrency = result.currency
      return result
    },

    listDimensionValues: cache(
      'listDimensionValues',
      (column: DimensionColumn, range: DateRange, limit?: number) =>
        source.listDimensionValues(column, range, limit),
      (_column, range) => ttlForRangeEnd(range.end),
    ),

    queryCostsByTag: cache(
      'queryCostsByTag',
      (range: DateRange, metric: CostColumn, tagKey: string, grain?: Grain) =>
        source.queryCostsByTag(range, metric, tagKey, grain),
      (range) => ttlForRangeEnd(range.end),
    ),

    totalCost: cache(
      'totalCost',
      (range: DateRange, metric: CostColumn) => source.totalCost(range, metric),
      (range) => ttlForRangeEnd(range.end),
    ),

    tagCoverage: cache(
      'tagCoverage',
      (range: DateRange, metric: CostColumn, requiredTags: readonly string[]) =>
        source.tagCoverage(range, metric, requiredTags),
      (range) => ttlForRangeEnd(range.end),
    ),

    listBudgets: cache('listBudgets', () => source.listBudgets(), fixed(BUDGET_TTL_SECONDS)),

    listAnomalies: cache('listAnomalies', () => source.listAnomalies(), fixed(ANOMALY_TTL_SECONDS)),

    // Free per request at the provider, but the call is slow and the answer
    // changes at most daily — Cost Optimization Hub refreshes on its own cycle.
    optimizations: cache('optimizations', () => source.optimizations(), fixed(OPEN_TTL_SECONDS)),

    // Four billable Cost Explorer calls plus three free describes. Worth caching
    // hard: an expiry date does not change between page views, and the money
    // figures move on the same schedule as everything else.
    commitments: cache(
      'commitments',
      (range: DateRange, grain?: Grain) => source.commitments(range, grain),
      (range) => ttlForRangeEnd(range.end),
    ),

    // Deliberately uncached: it makes no billable call, and `apiSpendUsd` is a
    // live counter that a cached copy would pin at whatever it was first read as.
    //
    // The currency is spliced in from the last observed result set. Residual
    // gap: a process that serves `getMeta` before any cost query still answers
    // USD. Recorded in STATE.md §3 rather than papered over.
    async getMeta() {
      const meta = await source.getMeta()
      return observedCurrency ? { ...meta, currency: observedCurrency } : meta
    },
  }
}
