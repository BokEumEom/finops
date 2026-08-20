import {
  ProviderError,
  type Connection,
  type ConnectionHealth,
  type CostProvider,
  type DimensionValue,
  type ProviderCapabilities,
} from '@finops/core'
import type {
  CostColumn,
  DateRange,
  DimensionColumn,
  FocusQuery,
  FocusResultRow,
  FocusResultSet,
  Grain,
} from '@finops/focus'
import type { AzureCostClient, AzureQueryResponse } from './client'
import {
  DATE_COLUMNS,
  DIMENSION_BY_COLUMN,
  QUERY_TYPE_BY_COLUMN,
  parseAmount,
  toAzureDimension,
  toAzureFilter,
  toGranularity,
  toPeriod,
  toScope,
} from './mapping'

/**
 * Azure Cost Management, as FOCUS.
 *
 * The second provider, and the reason there is a `@finops/provider-conformance`
 * package: until now "adding Azure touches no screen" was a claim the
 * architecture made about itself, enforced by a lint rule that can only see
 * imports. This is the test of it.
 *
 * **It has never run against an Azure tenant.** There is no Azure account behind
 * this build, so every line here is exercised against a stub and against the
 * shared contract, and nothing more. What that does and does not buy is worth
 * being exact about: the boundary is proven — the registry gained a case, the
 * screens gained nothing — and the request bodies are not. They are built from
 * the published Query API reference, and the first real tenant will find
 * whatever the reference does not say.
 *
 * Three differences from Cost Explorer are structural rather than incidental,
 * and each is a comment where it bites:
 *
 *  1. Amortized versus billed is the *dataset type*, not the metric name.
 *  2. Rows are positional arrays described by a separate `columns` list, so
 *     nothing can be read by key until the columns are indexed.
 *  3. There is no list price. `ListCost` is not declared rather than answered
 *     with actual cost, which would render every savings rate as 0%.
 */

/** Refuse to page forever. Azure does not bill per query; a runaway loop is
 *  still a runaway loop, and `nextLink` is server-controlled. */
const MAX_PAGES = 20

export interface AzureProviderOptions {
  readonly client: AzureCostClient
  /**
   * The aggregation column to sum.
   *
   * `Cost` on Microsoft Customer Agreement scopes, `PreTaxCost` on Enterprise
   * Agreement ones. Configuration rather than detection: the scope string does
   * not reliably say which is which, and guessing wrong returns an error from
   * Azure rather than a wrong number — but only after somebody has deployed it.
   * Naming it in the environment means the error says what to change.
   */
  readonly costColumn?: 'Cost' | 'PreTaxCost'
}

export class AzureCostProvider implements CostProvider {
  readonly id = 'azure' as const
  readonly displayName = 'Microsoft Azure'

  constructor(private readonly options: AzureProviderOptions) {}

  capabilities(): ProviderCapabilities {
    return {
      grains: ['daily', 'monthly'],
      // ResourceId is a groupable dimension over the whole retained window,
      // unlike Cost Explorer's 14-day resource plane. `null` says "as far back
      // as history goes" and is the honest answer here.
      resourceLevel: true,
      resourceLevelDays: null,
      // Cost Management retains 13 months of query history on most scopes.
      maxHistoryMonths: 13,
      // The Query API takes more, but two is what every screen here asks for and
      // a ceiling nobody has tested past is not a capability.
      maxGroupByColumns: 2,
      supportedColumns: new Set(Object.keys(DIMENSION_BY_COLUMN) as DimensionColumn[]),
      // No ListCost and no ContractedCost: the Query API does not expose public
      // or negotiated rates at all.
      supportedMetrics: new Set<CostColumn>(['EffectiveCost', 'BilledCost']),
      // The Query API is not metered. That is not a reason to loop: `MAX_PAGES`
      // still holds, and rate limits are real even when invoices are not.
      costPerQueryUsd: 0,
      features: {
        // Each of these is a separate Azure API — Cost Anomaly alerts, the
        // Consumption budgets API, the forecast endpoint, and reservation
        // utilization. Declaring them false is what makes the screens degrade
        // instead of erroring, and it is accurate rather than modest.
        anomalies: false,
        budgets: false,
        forecast: false,
        tagGrouping: true,
        commitments: false,
      },
    }
  }

  async checkConnection(connection: Connection): Promise<ConnectionHealth> {
    const checkedAt = new Date().toISOString()

    try {
      // The cheapest query that proves both the token and the scope: one day,
      // no grouping. A permission failure and a wrong scope look different, and
      // both come back as the message rather than as a thrown error.
      const end = new Date()
      const start = new Date(end.getTime() - 2 * 86_400_000)

      await this.options.client.query(toScope(connection.id), {
        type: 'ActualCost',
        timeframe: 'Custom',
        timePeriod: { from: iso(start), to: iso(end) },
        dataset: {
          granularity: 'None',
          aggregation: { totalCost: { name: this.costColumn(), function: 'Sum' } },
        },
      })

      return { ok: true, checkedAt, message: 'Connected. Cost Management is readable.' }
    } catch (error) {
      const providerError =
        error instanceof ProviderError
          ? error
          : new ProviderError('upstream', error instanceof Error ? error.message : String(error))

      return {
        ok: false,
        checkedAt,
        message: providerError.message,
        ...(providerError.kind === 'forbidden'
          ? { missingPermissions: ['Microsoft.CostManagement/query/action'] }
          : {}),
      }
    }
  }

  async queryCosts(connection: Connection, query: FocusQuery): Promise<FocusResultSet> {
    const capabilities = this.capabilities()

    if (!capabilities.supportedMetrics.has(query.metric)) {
      throw new ProviderError(
        'unsupported',
        `Cost Management cannot report ${query.metric}. Supported: ${[...capabilities.supportedMetrics].join(', ')}. ` +
          'List and contracted rates live in the price sheet, not in the Query API.',
      )
    }
    if (query.groupBy.length > capabilities.maxGroupByColumns) {
      throw new ProviderError(
        'unsupported',
        `This adapter groups by at most ${capabilities.maxGroupByColumns} dimensions; ${query.groupBy.length} were requested.`,
      )
    }

    const filter = toAzureFilter(query.filters)
    const body = {
      type: QUERY_TYPE_BY_COLUMN[query.metric],
      timeframe: 'Custom',
      // `to` is inclusive in Cost Management and `end` is exclusive here, so the
      // last day of the window is `end` minus one. Passing `end` straight
      // through would silently add a day to every range on every screen.
      timePeriod: { from: query.range.start, to: exclusiveEndToInclusive(query.range.end) },
      dataset: {
        granularity: toGranularity(query.grain),
        aggregation: { totalCost: { name: this.costColumn(), function: 'Sum' } },
        ...(query.groupBy.length > 0
          ? { grouping: query.groupBy.map((column) => ({ type: 'Dimension', name: toAzureDimension(column) })) }
          : {}),
        ...(filter ? { filter } : {}),
      },
    }

    const { rows, currency } = await this.paginate(connection, body, query.groupBy, query.grain)

    return {
      rows,
      metric: query.metric,
      grain: query.grain,
      groupBy: query.groupBy,
      // Azure reports the unit as a column beside the amount. Falling back to
      // USD only when nothing came back at all — the same rule the AWS adapter
      // arrived at after rendering a KRW account as dollars.
      currency: currency ?? 'USD',
      source: 'live',
      asOf: new Date().toISOString().slice(0, 10),
    }
  }

  async listDimensionValues(
    connection: Connection,
    column: DimensionColumn,
    range: DateRange,
    limit = 50,
  ): Promise<readonly DimensionValue[]> {
    // Grouped with no time buckets, which is the same question the dedicated
    // dimensions endpoint answers and one fewer shape to maintain — and unlike
    // that endpoint it comes back with the spend attached, so callers get a
    // ranked list rather than an alphabet.
    const result = await this.queryCosts(connection, {
      range,
      metric: 'BilledCost',
      grain: 'monthly',
      groupBy: [column],
      filters: [],
    })

    const totals = new Map<string, number>()
    for (const row of result.rows) {
      const key = row.groups[column] ?? '(none)'
      totals.set(key, (totals.get(key) ?? 0) + row.cost)
    }

    return [...totals.entries()]
      .map(([value, cost]) => ({ value, cost }))
      .sort((a, b) => b.cost - a.cost)
      .slice(0, limit)
  }

  async queryCostsByTag(
    connection: Connection,
    range: DateRange,
    metric: CostColumn,
    tagKey: string,
    grain: Grain = 'monthly',
  ): Promise<readonly { period: string; groupValue: string | null; cost: number }[]> {
    const body = {
      type: QUERY_TYPE_BY_COLUMN[metric] ?? 'ActualCost',
      timeframe: 'Custom',
      timePeriod: { from: range.start, to: exclusiveEndToInclusive(range.end) },
      dataset: {
        granularity: toGranularity(grain),
        aggregation: { totalCost: { name: this.costColumn(), function: 'Sum' } },
        // `TagKey`, not `Dimension`. Grouping by a tag is a different grouping
        // type in Cost Management, and asking for a tag as a dimension returns
        // an error rather than an empty result.
        grouping: [{ type: 'TagKey', name: tagKey }],
      },
    }

    const { rows } = await this.paginate(connection, body, [tagKey as DimensionColumn], grain)

    return rows.map((row) => ({
      period: row.period,
      // Untagged cost comes back under an empty value. `null` is what the
      // coverage screens read as "nobody wrote an owner on this".
      groupValue: row.groups[tagKey] ? (row.groups[tagKey] as string) : null,
      cost: row.cost,
    }))
  }

  private costColumn(): string {
    return this.options.costColumn ?? 'Cost'
  }

  /**
   * Follow `nextLink`, indexing the columns on every page.
   *
   * The column order is a property of the response, not of the request, and a
   * continuation page is a fresh response. Indexing once and reusing it across
   * pages would work until the day it did not, and the failure would be silent:
   * every cost read out of the currency column.
   */
  private async paginate(
    connection: Connection,
    body: unknown,
    groupBy: readonly DimensionColumn[],
    grain: Grain,
  ): Promise<{ rows: FocusResultRow[]; currency: string | undefined }> {
    const scope = toScope(connection.id)
    const rows: FocusResultRow[] = []
    let currency: string | undefined
    let next: string | undefined
    let page = 0

    do {
      const response: AzureQueryResponse = await this.options.client.query(scope, body, next)
      const columns = (response.properties?.columns ?? []).map((column) => column.name ?? '')

      const costIndex = columns.indexOf(this.costColumn())
      const dateIndex = columns.findIndex((name) => (DATE_COLUMNS as readonly string[]).includes(name))
      const currencyIndex = columns.indexOf('Currency')
      const groupIndexes = groupBy.map((column) => {
        const azure = DIMENSION_BY_COLUMN[column] ?? column
        // A tag grouping comes back under the tag key itself, so try the mapped
        // dimension first and the raw name second.
        const index = columns.indexOf(azure)
        return index >= 0 ? index : columns.indexOf(column)
      })

      for (const cells of response.properties?.rows ?? []) {
        const period = dateIndex >= 0 ? toPeriod(cells[dateIndex], grain) : undefined
        // A row with no readable bucket cannot be placed on a time axis. Dropping
        // it loses money from a total; keeping it puts money in the wrong month.
        // Neither is good, and the first one is at least visible as a gap.
        if (period === undefined) continue

        const groups: Record<string, string> = {}
        groupBy.forEach((column, i) => {
          const index = groupIndexes[i] ?? -1
          groups[column] = index >= 0 ? String(cells[index] ?? '') : ''
        })

        if (currencyIndex >= 0 && currency === undefined) {
          const unit = cells[currencyIndex]
          if (typeof unit === 'string' && unit.length > 0) currency = unit
        }

        rows.push({ period, groups, cost: parseAmount(costIndex >= 0 ? cells[costIndex] : 0) })
      }

      next = response.properties?.nextLink
      page += 1
    } while (next && page < MAX_PAGES)

    return { rows, currency }
  }
}

/** Cost Management's `to` is inclusive; every range in this codebase is not. */
function exclusiveEndToInclusive(end: string): string {
  return new Date(Date.parse(`${end}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10)
}
