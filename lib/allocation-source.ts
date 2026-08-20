import type { CostColumn, DateRange, Grain } from '@finops/focus'
import type { CostSource, TagGroupRow } from '@finops/core'

/**
 * Cost grouped by account, in the shape the tag path already produces.
 *
 * `queryCostsByTag` exists because tags are not a FOCUS column — they are a
 * bag under one. Accounts *are* a column, so this needs no source method of its
 * own; folding `queryCosts` here keeps `CostSource` from growing a second
 * grouping API that every provider would then have to implement identically.
 *
 * **`SubAccountId`, not `SubAccountName`.** The whole argument of the mapping
 * layer is that grouping keys must survive being renamed, and an account name is
 * as renameable as a tag value. An id is the stable thing, which is exactly what
 * an `account` rule is written against. The cost of that choice is that an
 * unmapped row reads as twelve digits — which is what the unmapped table is for.
 */
export async function costByAccount(
  source: CostSource,
  range: DateRange,
  metric: CostColumn,
  grain: Grain = 'monthly',
): Promise<readonly TagGroupRow[]> {
  const result = await source.queryCosts({
    range,
    metric,
    grain,
    groupBy: ['SubAccountId'],
    filters: [],
  })

  return result.rows.map((row) => ({
    period: row.period,
    // An empty id is not an account, and `applyMapping` reads null as "no
    // owner written on this charge" — which is the truth for a charge the
    // provider could not place.
    groupValue: row.groups['SubAccountId'] || null,
    cost: row.cost,
  }))
}
