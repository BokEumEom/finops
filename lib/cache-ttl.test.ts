import { describe, expect, it } from 'vitest'
import { EDGE_TTL_SECONDS, OPEN_TTL_SECONDS, SETTLED_TTL_SECONDS, ttlForRangeEnd } from './cache-ttl'

/** Mid-month, so "current month" and "previous month" are unambiguous. */
const TODAY = new Date('2026-08-19T00:00:00Z')

describe('ttlForRangeEnd', () => {
  it('caches the freshness edge briefly, because that is where numbers still move', () => {
    expect(ttlForRangeEnd('2026-08-19', TODAY)).toBe(EDGE_TTL_SECONDS)
    expect(ttlForRangeEnd('2026-08-17', TODAY)).toBe(EDGE_TTL_SECONDS)
  })

  it('treats the current month as open', () => {
    expect(ttlForRangeEnd('2026-08-10', TODAY)).toBe(OPEN_TTL_SECONDS)
    expect(ttlForRangeEnd('2026-08-01', TODAY)).toBe(OPEN_TTL_SECONDS)
  })

  /**
   * The previous month is not settled yet.
   *
   * AWS finalizes an invoice several days into the following month, and credits
   * and refunds land later still. Treating July as immutable on August 1st would
   * pin a figure that is still being adjusted.
   */
  it('treats the previous month as open too', () => {
    expect(ttlForRangeEnd('2026-07-31', TODAY)).toBe(OPEN_TTL_SECONDS)
    expect(ttlForRangeEnd('2026-07-01', TODAY)).toBe(OPEN_TTL_SECONDS)
  })

  /**
   * The point of the whole file.
   *
   * A closed billing period does not change, so re-asking Cost Explorer about it
   * every three hours bought nothing and cost $0.01 a question. The expensive
   * queries are exactly the ones that reach furthest back — twelve-month trends,
   * year-over-year comparisons — and they were paying full price on every
   * revalidation.
   */
  it('caches settled periods for a long time, because they cannot change', () => {
    expect(ttlForRangeEnd('2026-06-30', TODAY)).toBe(SETTLED_TTL_SECONDS)
    expect(ttlForRangeEnd('2025-08-01', TODAY)).toBe(SETTLED_TTL_SECONDS)
  })

  it('orders the tiers so the edge is always the shortest', () => {
    expect(EDGE_TTL_SECONDS).toBeLessThan(OPEN_TTL_SECONDS)
    expect(OPEN_TTL_SECONDS).toBeLessThan(SETTLED_TTL_SECONDS)
  })

  it('falls back to the open TTL for an unparseable date rather than caching it for a week', () => {
    expect(ttlForRangeEnd('not-a-date', TODAY)).toBe(OPEN_TTL_SECONDS)
  })

  /** A range ending in the future is a forecast window, not a settled one. */
  it('does not treat a future end date as settled', () => {
    expect(ttlForRangeEnd('2026-12-31', TODAY)).toBe(EDGE_TTL_SECONDS)
  })

  it('handles a January date without walking into month -1', () => {
    const january = new Date('2026-01-15T00:00:00Z')
    expect(ttlForRangeEnd('2025-12-20', january)).toBe(OPEN_TTL_SECONDS)
    expect(ttlForRangeEnd('2025-11-30', january)).toBe(SETTLED_TTL_SECONDS)
  })
})
