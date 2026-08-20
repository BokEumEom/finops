import type { Client } from '@libsql/client'
import type {
  CostColumn,
  DateRange,
  DimensionColumn,
  FocusQuery,
  FocusResultRow,
  FocusResultSet,
  Grain,
} from '@finops/focus'
import { DIMENSION_SQL, METRIC_SQL, PROMOTED_TAG_SQL } from '../schema'
import type {
  Anomaly,
  Budget,
  CostStore,
  DatasetMeta,
  DimensionValue,
  TagGroupRow,
} from '../types'
import { createStoreClient, num, str } from './client'
import { queryCommitmentReport } from './commitments'
import { queryTagCoverage } from './coverage'
import { queryOptimizations } from './optimization'
import {
  buildCostQuery,
  buildDimensionValuesQuery,
  buildTotalQuery,
} from './query-builder'

const OTHER_LABEL = 'Other'

export class LibsqlCostStore implements CostStore {
  constructor(private readonly client: Client) {}

  static open(): LibsqlCostStore {
    return new LibsqlCostStore(createStoreClient())
  }

  async queryCosts(query: FocusQuery): Promise<FocusResultSet> {
    const { sql, args } = buildCostQuery(query)
    const result = await this.client.execute({ sql, args: [...args] })

    const rows: FocusResultRow[] = result.rows.map((r) => ({
      period: str(r['period']),
      groups: Object.fromEntries(
        query.groupBy.map((column, i) => [column, str(r[`g${i}`]) || '(none)']),
      ),
      cost: num(r['cost']),
    }))

    const meta = await this.getMeta()

    return {
      rows: query.limit ? collapseToTopN(rows, query.groupBy, query.limit) : rows,
      metric: query.metric,
      grain: query.grain,
      groupBy: query.groupBy,
      currency: meta.currency,
      source: 'store',
      asOf: meta.endDate,
    }
  }

  async listDimensionValues(
    column: DimensionColumn,
    range: DateRange,
    limit = 50,
  ): Promise<readonly DimensionValue[]> {
    const { sql, args } = buildDimensionValuesQuery(
      DIMENSION_SQL[column],
      METRIC_SQL['EffectiveCost'],
      range,
      limit,
    )
    const result = await this.client.execute({ sql, args: [...args] })
    return result.rows.map((r) => ({ value: str(r['value']), cost: num(r['cost']) }))
  }

  async queryCostsByTag(
    range: DateRange,
    metric: CostColumn,
    tagKey: string,
    grain: Grain = 'monthly',
  ): Promise<readonly TagGroupRow[]> {
    const column = PROMOTED_TAG_SQL[tagKey]
    if (!column) {
      throw new Error(
        `Tag "${tagKey}" is not indexed. Promoted tag keys are: ${Object.keys(PROMOTED_TAG_SQL).join(', ')}.`,
      )
    }

    const period = grain === 'monthly' ? 'substr(charge_period_start, 1, 7)' : 'charge_period_start'

    const result = await this.client.execute({
      sql:
        `SELECT ${period} AS period, ${column} AS group_value, SUM(${METRIC_SQL[metric]}) AS cost` +
        ` FROM focus_charge` +
        ` WHERE charge_period_start >= ? AND charge_period_start < ?` +
        ` GROUP BY period, group_value HAVING cost <> 0 ORDER BY period ASC`,
      args: [range.start, range.end],
    })

    return result.rows.map((r) => {
      const raw = r['group_value']
      return {
        period: str(r['period']),
        groupValue: raw === null || raw === undefined || raw === '' ? null : str(raw),
        cost: num(r['cost']),
      }
    })
  }

  async totalCost(range: DateRange, metric: CostColumn): Promise<number> {
    const { sql, args } = buildTotalQuery(range, METRIC_SQL[metric])
    const result = await this.client.execute({ sql, args: [...args] })
    return num(result.rows[0]?.['cost'])
  }

  async tagCoverage(range: DateRange, metric: CostColumn, requiredTags: readonly string[]) {
    return queryTagCoverage(this.client, range, metric, requiredTags)
  }

  /**
   * Budgets with month-to-date actuals and a straight-line projection.
   *
   * The projection is deliberately naive: a linear run-rate is transparent and
   * every finance partner already knows how to argue with it, which is worth
   * more here than an accurate model nobody can interrogate.
   */
  async listBudgets(): Promise<readonly Budget[]> {
    const definitions = await this.client.execute(
      'SELECT id, name, scope, scope_value, monthly_limit FROM budget',
    )
    if (definitions.rows.length === 0) return []

    const currentMonth = await this.currentBillingPeriod()
    if (!currentMonth) return []

    const elapsed = await this.client.execute({
      sql: 'SELECT MAX(charge_period_start) AS last_day FROM focus_charge WHERE billing_period_start = ?',
      args: [currentMonth],
    })
    const lastDay = str(elapsed.rows[0]?.['last_day']) || currentMonth
    const daysElapsed = Math.max(1, Number(lastDay.slice(8, 10)))
    const daysInMonth = daysInMonthOf(currentMonth)

    const budgets: Budget[] = []
    for (const row of definitions.rows) {
      const scope = str(row['scope']) === 'team' ? 'team' : 'account'
      const scopeValue = str(row['scope_value'])
      const column = scope === 'team' ? 'tag_team' : 'sub_account_name'

      const actualResult = await this.client.execute({
        sql: `SELECT SUM(effective_cost) AS cost FROM focus_charge WHERE billing_period_start = ? AND ${column} = ?`,
        args: [currentMonth, scopeValue],
      })
      const actual = num(actualResult.rows[0]?.['cost'])

      budgets.push({
        id: str(row['id']),
        name: str(row['name']),
        scope,
        scopeValue,
        monthlyLimit: num(row['monthly_limit']),
        actual,
        forecast: (actual / daysElapsed) * daysInMonth,
      })
    }

    return budgets.sort((a, b) => b.actual / b.monthlyLimit - a.actual / a.monthlyLimit)
  }

  async listAnomalies(): Promise<readonly Anomaly[]> {
    const result = await this.client.execute(
      'SELECT id, detected_on, start_date, end_date, account_name, service_name, impact, baseline, cause' +
        ' FROM anomaly ORDER BY start_date DESC',
    )
    return result.rows.map((r) => ({
      id: str(r['id']),
      detectedOn: str(r['detected_on']),
      startDate: str(r['start_date']),
      endDate: str(r['end_date']),
      accountName: str(r['account_name']),
      serviceName: str(r['service_name']),
      impact: num(r['impact']),
      baseline: num(r['baseline']),
      cause: str(r['cause']),
    }))
  }

  /**
   * Derived from the same charge rows everything else reads, so the commitment
   * screen reconciles with the Overview instead of being a parallel invention.
   */
  async commitments(range: DateRange, grain: Grain = 'monthly') {
    return queryCommitmentReport(this.client, range, grain)
  }

  optimizations() {
    return queryOptimizations(this.client)
  }

  async getMeta(): Promise<DatasetMeta> {
    const [metaRows, counts] = await Promise.all([
      this.client.execute('SELECT key, value FROM dataset_meta'),
      this.client.execute(
        'SELECT COUNT(*) AS n, MIN(charge_period_start) AS lo, MAX(charge_period_end) AS hi,' +
          ' MAX(billing_currency) AS currency FROM focus_charge',
      ),
    ])

    const meta = new Map(metaRows.rows.map((r) => [str(r['key']), str(r['value'])]))
    const stats = counts.rows[0]

    return {
      startDate: meta.get('startDate') ?? str(stats?.['lo']),
      endDate: meta.get('endDate') ?? str(stats?.['hi']),
      currency: str(stats?.['currency']) || 'USD',
      generatedFor: meta.get('generatedFor') ?? '',
      rowCount: num(stats?.['n']),
      isSeed: meta.get('isSeed') === 'true',
      providerId: 'seed',
    }
  }

  async close(): Promise<void> {
    this.client.close()
  }

  private async currentBillingPeriod(): Promise<string | null> {
    const result = await this.client.execute(
      'SELECT MAX(billing_period_start) AS period FROM focus_charge',
    )
    return str(result.rows[0]?.['period']) || null
  }
}

function daysInMonthOf(monthStart: string): number {
  const date = new Date(`${monthStart}T00:00:00.000Z`)
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
}

/**
 * Keep the `limit` largest groups by total cost and fold the rest into "Other".
 *
 * Done after aggregation rather than with a SQL window function so that the tail
 * is preserved as a single honest bucket instead of silently dropped — a chart
 * whose slices do not sum to the total is worse than no chart.
 */
function collapseToTopN(
  rows: readonly FocusResultRow[],
  groupBy: readonly DimensionColumn[],
  limit: number,
): FocusResultRow[] {
  if (groupBy.length === 0) return [...rows]

  const keyOf = (row: FocusResultRow) => groupBy.map((c) => row.groups[c] ?? '').join('\u0000')

  const totals = new Map<string, number>()
  for (const row of rows) totals.set(keyOf(row), (totals.get(keyOf(row)) ?? 0) + row.cost)

  const kept = new Set(
    [...totals.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([key]) => key),
  )
  if (kept.size === totals.size) return [...rows]

  const merged = new Map<string, FocusResultRow>()
  for (const row of rows) {
    const isKept = kept.has(keyOf(row))
    const groups = isKept
      ? row.groups
      : Object.fromEntries(groupBy.map((c, i) => [c, i === 0 ? OTHER_LABEL : '']))
    const mergeKey = `${row.period}\u0000${Object.values(groups).join('\u0000')}`
    const existing = merged.get(mergeKey)
    merged.set(
      mergeKey,
      existing ? { ...existing, cost: existing.cost + row.cost } : { ...row, groups },
    )
  }

  return [...merged.values()]
}
