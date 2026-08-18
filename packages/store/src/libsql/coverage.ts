import type { Client } from '@libsql/client'
import type { CostColumn, DateRange } from '@finops/focus'
import { METRIC_SQL, PROMOTED_TAG_SQL } from '../schema'
import { num, str } from './client'
import type { CoverageReport, TagCoverage, UncoveredResource } from '../types'

const OFFENDER_LIMIT = 25

/**
 * Tag coverage, measured in money rather than resource count.
 *
 * A thousand untagged Lambda functions costing $4 a month matter less than one
 * untagged RDS cluster costing $9,000, so every figure here is cost-weighted.
 * Ranking by resource count is the standard mistake and it sends teams to clean
 * up the cheapest corner of their estate first.
 */
export async function queryTagCoverage(
  client: Client,
  range: DateRange,
  metric: CostColumn,
  requiredTags: readonly string[],
): Promise<CoverageReport> {
  const metricColumn = METRIC_SQL[metric]
  const tagColumns = requiredTags
    .map((tag) => ({ tag, column: PROMOTED_TAG_SQL[tag] }))
    .filter((t): t is { tag: string; column: string } => Boolean(t.column))

  if (tagColumns.length === 0) {
    return { totalCost: 0, fullyTaggedCost: 0, byTag: [], worstOffenders: [] }
  }

  // Commitment purchases and unused-commitment rows have no resource to tag, so
  // including them would understate coverage against work anyone can actually do.
  const taggableFilter = `charge_category = 'Usage' AND resource_id <> ''`

  const perTagSelects = tagColumns
    .map(
      ({ column }, i) =>
        `SUM(CASE WHEN ${column} IS NOT NULL AND ${column} <> '' THEN ${metricColumn} ELSE 0 END) AS covered${i}`,
    )
    .join(', ')

  const allTagsPredicate = tagColumns
    .map(({ column }) => `${column} IS NOT NULL AND ${column} <> ''`)
    .join(' AND ')

  const summary = await client.execute({
    sql:
      `SELECT SUM(${metricColumn}) AS total, ${perTagSelects},` +
      ` SUM(CASE WHEN ${allTagsPredicate} THEN ${metricColumn} ELSE 0 END) AS fully_tagged` +
      ` FROM focus_charge` +
      ` WHERE charge_period_start >= ? AND charge_period_start < ? AND ${taggableFilter}`,
    args: [range.start, range.end],
  })

  const row = summary.rows[0]
  const totalCost = num(row?.['total'])

  const byTag: TagCoverage[] = tagColumns.map(({ tag }, i) => {
    const covered = num(row?.[`covered${i}`])
    return { tagKey: tag, coveredCost: covered, uncoveredCost: Math.max(0, totalCost - covered) }
  })

  const offenders = await client.execute({
    sql:
      `SELECT resource_name, resource_id, sub_account_name, service_name,` +
      tagColumns.map(({ column }, i) => ` MAX(${column}) AS tag${i},`).join('') +
      ` SUM(${metricColumn}) AS cost` +
      ` FROM focus_charge` +
      ` WHERE charge_period_start >= ? AND charge_period_start < ? AND ${taggableFilter}` +
      `   AND NOT (${allTagsPredicate})` +
      ` GROUP BY resource_id` +
      ` ORDER BY cost DESC LIMIT ?`,
    args: [range.start, range.end, OFFENDER_LIMIT],
  })

  const worstOffenders: UncoveredResource[] = offenders.rows.map((r) => ({
    resourceName: str(r['resource_name']),
    resourceId: str(r['resource_id']),
    accountName: str(r['sub_account_name']),
    serviceName: str(r['service_name']),
    cost: num(r['cost']),
    missingTags: tagColumns.filter((_, i) => !str(r[`tag${i}`])).map(({ tag }) => tag),
  }))

  return { totalCost, fullyTaggedCost: num(row?.['fully_tagged']), byTag, worstOffenders }
}
