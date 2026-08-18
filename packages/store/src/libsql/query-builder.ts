import type { DateRange, Filter, FocusQuery, Grain } from '@finops/focus'
import { DIMENSION_SQL, METRIC_SQL } from '../schema'

export interface BuiltQuery {
  readonly sql: string
  readonly args: readonly (string | number)[]
}

/** Monthly buckets key on `YYYY-MM`; daily buckets key on the charge date itself. */
function periodExpression(grain: Grain): string {
  return grain === 'monthly' ? "substr(charge_period_start, 1, 7)" : 'charge_period_start'
}

/**
 * Build the WHERE clause.
 *
 * Column identifiers come only from `DIMENSION_SQL`, keyed by a zod-validated
 * enum, so they are never caller-controlled text. Values are always bound.
 */
function buildWhere(
  range: DateRange,
  filters: readonly Filter[],
): { clause: string; args: (string | number)[] } {
  const conditions = ['charge_period_start >= ?', 'charge_period_start < ?']
  const args: (string | number)[] = [range.start, range.end]

  for (const filter of filters) {
    const column = DIMENSION_SQL[filter.column]
    const placeholders = filter.values.map(() => '?').join(', ')
    conditions.push(`${column} ${filter.operator === 'in' ? 'IN' : 'NOT IN'} (${placeholders})`)
    args.push(...filter.values)
  }

  return { clause: conditions.join(' AND '), args }
}

export function buildCostQuery(query: FocusQuery): BuiltQuery {
  const metric = METRIC_SQL[query.metric]
  const period = periodExpression(query.grain)
  const { clause, args } = buildWhere(query.range, query.filters)

  const groupSelects = query.groupBy.map((column, i) => `${DIMENSION_SQL[column]} AS g${i}`)
  const groupKeys = ['period', ...query.groupBy.map((_, i) => `g${i}`)]

  const sql = [
    `SELECT ${period} AS period`,
    groupSelects.length > 0 ? `, ${groupSelects.join(', ')}` : '',
    `, SUM(${metric}) AS cost`,
    ` FROM focus_charge`,
    ` WHERE ${clause}`,
    ` GROUP BY ${groupKeys.join(', ')}`,
    ` HAVING cost <> 0`,
    ` ORDER BY period ASC`,
  ].join('')

  return { sql, args }
}

export function buildTotalQuery(range: DateRange, metricColumn: string): BuiltQuery {
  return {
    sql: `SELECT SUM(${metricColumn}) AS cost FROM focus_charge WHERE charge_period_start >= ? AND charge_period_start < ?`,
    args: [range.start, range.end],
  }
}

export function buildDimensionValuesQuery(
  sqlColumn: string,
  metricColumn: string,
  range: DateRange,
  limit: number,
): BuiltQuery {
  return {
    sql:
      `SELECT ${sqlColumn} AS value, SUM(${metricColumn}) AS cost` +
      ` FROM focus_charge` +
      ` WHERE charge_period_start >= ? AND charge_period_start < ? AND ${sqlColumn} <> ''` +
      ` GROUP BY value ORDER BY cost DESC LIMIT ?`,
    args: [range.start, range.end, limit],
  }
}
