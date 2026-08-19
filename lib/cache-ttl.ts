/**
 * How long an answer is worth keeping, decided by how settled the data is.
 *
 * Cost Explorer charges $0.01 per paginated request, and the cache is the layer
 * that actually keeps that bill down — the budget guard in `@finops/core` is a
 * backstop for misses, not the primary control. A single flat TTL therefore
 * spends money on the one thing that provably cannot change: a closed billing
 * period. Asking again about June, every three hours, forever, buys nothing.
 *
 * The queries that reach furthest back are also the widest — twelve-month
 * trends, year-over-year comparisons, the default six-month Overview — so the
 * flat TTL was charging full price for exactly the most expensive questions.
 *
 * Three tiers, by the end of the range being asked about:
 *
 *  - **Edge** — within the last few days, or in the future. Billing data is
 *    still landing here and this is the window anomaly response cares about.
 *  - **Open** — the current or previous calendar month. AWS finalizes an
 *    invoice several days into the following month and credits land later
 *    still, so last month is not settled just because it ended.
 *  - **Settled** — anything older. It does not change.
 */

/** Data is still arriving. Short enough that an anomaly is not hours stale. */
export const EDGE_TTL_SECONDS = 15 * 60

/** Billed but not final: adjustments, credits, and refunds still post here. */
export const OPEN_TTL_SECONDS = 3 * 60 * 60

/** A closed period is immutable. The TTL exists only to bound cache growth. */
export const SETTLED_TTL_SECONDS = 7 * 24 * 60 * 60

/** Days back from today that still count as the freshness edge. */
const EDGE_DAYS = 3

const DAY_MS = 86_400_000

/**
 * Pick a TTL from the last date a query asks about.
 *
 * Keyed on the range *end* rather than the start: a query covering twelve months
 * up to yesterday is as volatile as a query covering yesterday alone, because
 * the volatile part is what it includes most recently.
 */
export function ttlForRangeEnd(end: string, now: Date = new Date()): number {
  const endMs = Date.parse(`${end}T00:00:00Z`)

  // An unparseable date is a bug somewhere upstream. Cache it as open rather
  // than settled: being wrong for three hours is recoverable, a week is not.
  if (Number.isNaN(endMs)) return OPEN_TTL_SECONDS

  const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())

  if (endMs >= todayMs - EDGE_DAYS * DAY_MS) return EDGE_TTL_SECONDS

  // Start of the previous calendar month. Passing month index -1 to Date.UTC
  // rolls the year back on its own, so January needs no special case.
  const openFrom = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)

  return endMs >= openFrom ? OPEN_TTL_SECONDS : SETTLED_TTL_SECONDS
}
