import {
  CostExplorerClient,
  GetAnomaliesCommand,
  GetCostAndUsageCommand,
  GetDimensionValuesCommand,
  type GetCostAndUsageCommandInput,
  type GroupDefinition,
} from '@aws-sdk/client-cost-explorer'
import type {
  CostColumn,
  DateRange,
  DimensionColumn,
  FocusQuery,
  FocusResultRow,
  FocusResultSet,
  Grain,
} from '@finops/focus'
import {
  ProviderError,
  type ApiBudget,
  type CommitmentReport,
  type Anomaly,
  type Connection,
  type ConnectionHealth,
  type CostProvider,
  type DimensionValue,
  type OptimizationReport,
  type ProviderCapabilities,
} from '@finops/core'
import { assumeMemberRole, resolveHostCredentials, toProviderError } from './credentials'
import { queryCommitmentReport } from './commitments'
import { listCommitments } from './inventory'
import { listPurchaseRecommendations } from './recommendations'
import { listOptimizations } from './optimization'
import {
  DIMENSION_BY_COLUMN,
  METRIC_BY_COLUMN,
  parseAmount,
  stripTagPrefix,
  toCostExplorerDimension,
  toCostExplorerGranularity,
  toCostExplorerFilter,
  toPeriod,
} from './mapping'

/**
 * Cost Explorer is only available in us-east-1 regardless of where your
 * workloads run. Sending the request anywhere else fails in a way that reads
 * like a permissions problem.
 */
const COST_EXPLORER_REGION = 'us-east-1'

/** Refuse to page forever. Each page is a billable request. */
const MAX_PAGES = 12

export interface AwsProviderOptions {
  readonly budget: ApiBudget
  /** Role reached by exchanging this deployment's OIDC token. Absent locally. */
  readonly hubRoleArn?: string
}

export class AwsCostProvider implements CostProvider {
  readonly id = 'aws' as const
  readonly displayName = 'Amazon Web Services'

  constructor(private readonly options: AwsProviderOptions) {}

  capabilities(): ProviderCapabilities {
    return {
      grains: ['daily', 'monthly'],
      resourceLevel: true,
      // GetCostAndUsageWithResources reaches back 14 days and no further; a
      // caller asking for 90 days of resource detail must be told, not truncated.
      resourceLevelDays: 14,
      maxHistoryMonths: 13,
      // Cost Explorer accepts at most two GroupBy entries.
      maxGroupByColumns: 2,
      supportedColumns: new Set(Object.keys(DIMENSION_BY_COLUMN) as DimensionColumn[]),
      supportedMetrics: new Set<CostColumn>(['EffectiveCost', 'BilledCost', 'ListCost']),
      costPerQueryUsd: 0.01,
      features: { anomalies: true, budgets: true, forecast: true, tagGrouping: true, commitments: true },
    }
  }

  async checkConnection(connection: Connection): Promise<ConnectionHealth> {
    const checkedAt = new Date().toISOString()

    try {
      const client = await this.client(connection)
      // The cheapest call that proves both credentials and ce:GetDimensionValues.
      const end = new Date()
      const start = new Date(end.getTime() - 2 * 86_400_000)
      this.options.budget.charge(1, 'checkConnection')

      await client.send(
        new GetDimensionValuesCommand({
          TimePeriod: { Start: iso(start), End: iso(end) },
          Dimension: 'SERVICE',
          MaxResults: 1,
        }),
      )

      return { ok: true, checkedAt, message: 'Connected. Cost Explorer is readable.' }
    } catch (error) {
      const providerError = error instanceof ProviderError ? error : toProviderError(error, connection.roleArn)
      return {
        ok: false,
        checkedAt,
        message: providerError.message,
        ...(providerError.kind === 'forbidden'
          ? { missingPermissions: ['ce:GetDimensionValues', 'ce:GetCostAndUsage'] }
          : {}),
      }
    }
  }

  async queryCosts(connection: Connection, query: FocusQuery): Promise<FocusResultSet> {
    const capabilities = this.capabilities()

    if (!capabilities.supportedMetrics.has(query.metric)) {
      throw new ProviderError(
        'unsupported',
        `Cost Explorer cannot report ${query.metric}. Supported: ${[...capabilities.supportedMetrics].join(', ')}.`,
      )
    }
    if (query.groupBy.length > capabilities.maxGroupByColumns) {
      throw new ProviderError(
        'unsupported',
        `Cost Explorer groups by at most ${capabilities.maxGroupByColumns} dimensions; ${query.groupBy.length} were requested. ` +
          'Ingest a FOCUS data export if you need deeper pivots.',
      )
    }

    const metric = METRIC_BY_COLUMN[query.metric]
    const filter = toCostExplorerFilter(query.filters)
    const groups: GroupDefinition[] = query.groupBy.map((column) => ({
      Type: 'DIMENSION',
      Key: toCostExplorerDimension(column),
    }))

    const input: GetCostAndUsageCommandInput = {
      TimePeriod: { Start: query.range.start, End: query.range.end },
      Granularity: toCostExplorerGranularity(query.grain),
      Metrics: [metric],
      ...(groups.length > 0 ? { GroupBy: groups } : {}),
      ...(filter ? { Filter: filter } : {}),
    }

    const { rows, currency } = await this.paginate(
      connection,
      input,
      metric,
      query.groupBy,
      query.grain,
    )

    return {
      rows,
      metric: query.metric,
      grain: query.grain,
      groupBy: query.groupBy,
      // Cost Explorer reports the unit per metric cell. This used to be
      // hardcoded to USD, which is right for most accounts and silently wrong
      // for the rest: every screen formats with whatever the source reports, so
      // a KRW account rendered ₩1,000,000 as "$1,000,000". USD remains the
      // fallback for a response that carries no unit at all — an empty result.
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
    const client = await this.client(connection)
    this.options.budget.charge(1, `listDimensionValues(${column})`)

    try {
      const response = await client.send(
        new GetDimensionValuesCommand({
          TimePeriod: { Start: range.start, End: range.end },
          Dimension: toCostExplorerDimension(column) as never,
          MaxResults: Math.min(limit, 1000),
        }),
      )

      // GetDimensionValues reports attributes, not spend, so cost is unknown here.
      // Returning 0 rather than inventing a figure keeps the caller honest.
      return (response.DimensionValues ?? []).map((value) => ({
        value: value.Value ?? '',
        cost: 0,
      }))
    } catch (error) {
      throw toProviderError(error)
    }
  }

  async queryCostsByTag(
    connection: Connection,
    range: DateRange,
    metric: CostColumn,
    tagKey: string,
    grain: Grain = 'monthly',
  ): Promise<readonly { period: string; groupValue: string | null; cost: number }[]> {
    const ceMetric = METRIC_BY_COLUMN[metric]
    const input: GetCostAndUsageCommandInput = {
      TimePeriod: { Start: range.start, End: range.end },
      Granularity: toCostExplorerGranularity(grain),
      Metrics: [ceMetric],
      GroupBy: [{ Type: 'TAG', Key: tagKey }],
    }

    // Tag rows carry no currency of their own: the caller sums them into a
    // coverage ratio, which is a proportion and therefore unitless.
    const { rows } = await this.paginate(connection, input, ceMetric, ['ServiceName'], grain)

    return rows.map((row) => ({
      period: row.period,
      // A tag group key arrives as `team$platform`; an empty suffix means untagged.
      groupValue: stripTagPrefix(row.groups['ServiceName'] ?? ''),
      cost: row.cost,
    }))
  }

  async listAnomalies(connection: Connection, range: DateRange): Promise<readonly Anomaly[]> {
    const client = await this.client(connection)
    this.options.budget.charge(1, 'listAnomalies')

    try {
      const response = await client.send(
        new GetAnomaliesCommand({
          DateInterval: { StartDate: range.start, EndDate: range.end },
        }),
      )

      return (response.Anomalies ?? []).map((anomaly, index) => ({
        id: anomaly.AnomalyId ?? `anomaly-${index}`,
        detectedOn: anomaly.AnomalyStartDate?.slice(0, 10) ?? range.start,
        startDate: anomaly.AnomalyStartDate?.slice(0, 10) ?? range.start,
        endDate: anomaly.AnomalyEndDate?.slice(0, 10) ?? range.end,
        accountName: anomaly.RootCauses?.[0]?.LinkedAccountName ?? anomaly.RootCauses?.[0]?.LinkedAccount ?? 'unknown',
        serviceName: anomaly.RootCauses?.[0]?.Service ?? 'unknown',
        impact: anomaly.Impact?.TotalImpact ?? 0,
        baseline: anomaly.Impact?.TotalExpectedSpend ?? 0,
        cause:
          anomaly.RootCauses?.[0]?.UsageType ??
          anomaly.RootCauses?.[0]?.Region ??
          'Cost Explorer did not attribute a root cause.',
      }))
    } catch (error) {
      throw toProviderError(error)
    }
  }

  /**
   * Page through a Cost Explorer result.
   *
   * Every page is separately billable, so the loop charges as it goes and stops
   * at a hard ceiling. An unbounded `while (NextPageToken)` on a wide query is
   * how a cost tool quietly becomes a cost centre.
   */
  private async paginate(
    connection: Connection,
    input: GetCostAndUsageCommandInput,
    metric: string,
    groupBy: readonly DimensionColumn[],
    grain: Grain,
  ): Promise<{ rows: FocusResultRow[]; currency: string | undefined }> {
    const client = await this.client(connection)
    const rows: FocusResultRow[] = []
    /** Taken from the first cell that carries one; every cell in a response agrees. */
    let currency: string | undefined
    let token: string | undefined
    let page = 0

    do {
      this.options.budget.charge(1, 'GetCostAndUsage')

      let response
      try {
        response = await client.send(
          new GetCostAndUsageCommand(token ? { ...input, NextPageToken: token } : input),
        )
      } catch (error) {
        throw toProviderError(error)
      }

      for (const result of response.ResultsByTime ?? []) {
        const period = toPeriod(result.TimePeriod?.Start, grain)

        if (groupBy.length === 0) {
          const cell = result.Total?.[metric]
          currency ??= cell?.Unit
          const amount = parseAmount(cell?.Amount)
          if (amount !== 0) rows.push({ period, groups: {}, cost: amount })
          continue
        }

        for (const group of result.Groups ?? []) {
          const cell = group.Metrics?.[metric]
          // Read before the zero check: a zero-cost group still names the unit,
          // and skipping it would leave a whole response looking currency-less.
          currency ??= cell?.Unit
          const amount = parseAmount(cell?.Amount)
          if (amount === 0) continue

          const groups: Record<string, string> = {}
          groupBy.forEach((column, i) => {
            groups[column] = group.Keys?.[i] ?? '(none)'
          })
          rows.push({ period, groups, cost: amount })
        }
      }

      token = response.NextPageToken
      page += 1
    } while (token && page < MAX_PAGES)

    if (token) {
      throw new ProviderError(
        'budget_exceeded',
        `Result exceeded ${MAX_PAGES} pages (${MAX_PAGES} billable requests). ` +
          'Narrow the range or group by fewer dimensions.',
      )
    }

    return { rows, currency }
  }

  /**
   * Commitment coverage, utilization, loss structure, and expiry inventory.
   *
   * Coverage and utilization come from Cost Explorer and are billable. The
   * expiry inventory comes from the Savings Plans, RDS, and EC2 describe APIs,
   * which are free and need permissions Cost Explorer does not — so it degrades
   * to a named gap rather than failing the whole report.
   */
  /**
   * Workload recommendations. Free per request, so the API budget is untouched —
   * unlike everything Cost Explorer answers.
   */
  async optimizations(connection: Connection): Promise<OptimizationReport> {
    const credentials = await this.credentialsFor(connection)
    return listOptimizations({ ...(credentials ? { credentials } : {}) })
  }

  async commitments(
    connection: Connection,
    range: DateRange,
    grain: Grain = 'monthly',
  ): Promise<CommitmentReport> {
    const credentials = await this.credentialsFor(connection)
    const region = connection.region ?? process.env['AWS_REGION'] ?? COST_EXPLORER_REGION

    const queryOptions = {
      budget: this.options.budget,
      ...(credentials ? { credentials } : {}),
    }

    // Recommendations are a separate grant and a separate failure. An account
    // that has not granted them should still see its own commitments.
    const recommendations = await listPurchaseRecommendations(queryOptions).catch(() => undefined)

    const report = await queryCommitmentReport(
      range,
      grain,
      queryOptions,
      async () => {
        const { commitments, failures } = await listCommitments({
          region,
          ...(credentials ? { credentials } : {}),
        })
        if (commitments.length === 0 && failures.length > 0) throw new Error(failures.join('; '))
        return commitments
      },
    )

    return { ...report, ...(recommendations ? { recommendations } : {}) }
  }

  /** The identity to call AWS with for this connection: assumed, or the host's. */
  private async credentialsFor(connection: Connection) {
    const context = {
      region: COST_EXPLORER_REGION,
      ...(this.options.hubRoleArn ? { hubRoleArn: this.options.hubRoleArn } : {}),
    }

    return connection.roleArn
      ? assumeMemberRole(context, connection.roleArn, connection.externalId)
      : resolveHostCredentials(context)
  }

  private async client(connection: Connection): Promise<CostExplorerClient> {
    const context = {
      region: COST_EXPLORER_REGION,
      ...(this.options.hubRoleArn ? { hubRoleArn: this.options.hubRoleArn } : {}),
    }

    if (connection.roleArn) {
      const credentials = await assumeMemberRole(context, connection.roleArn, connection.externalId)
      return new CostExplorerClient({ region: COST_EXPLORER_REGION, credentials })
    }

    const hostCredentials = resolveHostCredentials(context)
    return new CostExplorerClient({
      region: COST_EXPLORER_REGION,
      ...(hostCredentials ? { credentials: hostCredentials } : {}),
    })
  }
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10)
}
