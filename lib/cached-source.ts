import 'server-only'
import { unstable_cache } from 'next/cache'
import type { CostColumn, DateRange, DimensionColumn, FocusQuery, Grain } from '@finops/focus'
import type { CostSource } from '@finops/core'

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
 */

/** Billing data lands a few times a day; anything shorter just spends money. */
const COST_TTL_SECONDS = 60 * 60 * 3
/** Anomalies are the reason to look at all, so they get a tighter window. */
const ANOMALY_TTL_SECONDS = 60 * 15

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
  const cache = <A extends unknown[], R>(
    name: string,
    fn: (...args: A) => Promise<R>,
    revalidate: number,
  ) =>
    (...args: A): Promise<R> =>
      unstable_cache(() => fn(...args), key(namespace, name, ...args), {
        revalidate,
        tags: [`finops:${namespace}`, `finops:${namespace}:${name}`],
      })()

  return {
    queryCosts: cache('queryCosts', (q: FocusQuery) => source.queryCosts(q), COST_TTL_SECONDS),

    listDimensionValues: cache(
      'listDimensionValues',
      (column: DimensionColumn, range: DateRange, limit?: number) =>
        source.listDimensionValues(column, range, limit),
      COST_TTL_SECONDS,
    ),

    queryCostsByTag: cache(
      'queryCostsByTag',
      (range: DateRange, metric: CostColumn, tagKey: string, grain?: Grain) =>
        source.queryCostsByTag(range, metric, tagKey, grain),
      COST_TTL_SECONDS,
    ),

    totalCost: cache(
      'totalCost',
      (range: DateRange, metric: CostColumn) => source.totalCost(range, metric),
      COST_TTL_SECONDS,
    ),

    tagCoverage: cache(
      'tagCoverage',
      (range: DateRange, metric: CostColumn, requiredTags: readonly string[]) =>
        source.tagCoverage(range, metric, requiredTags),
      COST_TTL_SECONDS,
    ),

    listBudgets: cache('listBudgets', () => source.listBudgets(), COST_TTL_SECONDS),

    listAnomalies: cache('listAnomalies', () => source.listAnomalies(), ANOMALY_TTL_SECONDS),

    // Four billable Cost Explorer calls plus three free describes. Worth caching
    // hard: an expiry date does not change between page views, and the money
    // figures move on the same schedule as everything else.
    commitments: cache(
      'commitments',
      (range: DateRange, grain?: Grain) => source.commitments(range, grain),
      COST_TTL_SECONDS,
    ),

    // Deliberately uncached: it makes no billable call, and `apiSpendUsd` is a
    // live counter that a cached copy would pin at whatever it was first read as.
    getMeta: () => source.getMeta(),
  }
}
