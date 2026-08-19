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
  type Anomaly,
  type ApiBudget,
  type Budget,
  type CommitmentReport,
  type Connection,
  type CostSource,
  type CoverageReport,
  type OptimizationReport,
  type DimensionValue,
  type SourceMeta,
  type TagCoverage,
  type TagGroupRow,
} from '@finops/core'
import { AwsCostProvider } from './adapter'
import { listAwsBudgets } from './budgets'

export interface AwsSourceOptions {
  readonly connections: readonly Connection[]
  readonly budget: ApiBudget
  readonly hubRoleArn?: string
  /** How far back the provider has data, for the UI's date bounds. */
  readonly historyMonths?: number
}

/**
 * A live AWS-backed `CostSource`.
 *
 * Fans a question out across every configured connection and merges the FOCUS
 * rows. Merging happens here rather than in the adapter so the adapter stays a
 * thin translation of one account — the shape a second provider has to copy.
 */
export class AwsCostSource implements CostSource {
  private readonly provider: AwsCostProvider

  constructor(private readonly options: AwsSourceOptions) {
    this.provider = new AwsCostProvider({
      budget: options.budget,
      ...(options.hubRoleArn ? { hubRoleArn: options.hubRoleArn } : {}),
    })
  }

  async queryCosts(query: FocusQuery): Promise<FocusResultSet> {
    const results = await this.eachConnection((connection) =>
      this.provider.queryCosts(connection, query),
    )

    const merged = mergeRows(results.flatMap((r) => r.rows))

    return {
      rows: query.limit ? topN(merged, query.groupBy, query.limit) : merged,
      metric: query.metric,
      grain: query.grain,
      groupBy: query.groupBy,
      currency: singleCurrency(results.map((r) => r.currency)),
      source: 'live',
      asOf: new Date().toISOString().slice(0, 10),
    }
  }

  async listDimensionValues(
    column: DimensionColumn,
    range: DateRange,
    limit = 50,
  ): Promise<readonly DimensionValue[]> {
    const results = await this.eachConnection((connection) =>
      this.provider.listDimensionValues(connection, column, range, limit),
    )

    const seen = new Map<string, number>()
    for (const value of results.flat()) {
      seen.set(value.value, (seen.get(value.value) ?? 0) + value.cost)
    }

    return [...seen.entries()]
      .map(([value, cost]) => ({ value, cost }))
      .sort((a, b) => b.cost - a.cost || a.value.localeCompare(b.value))
      .slice(0, limit)
  }

  async queryCostsByTag(
    range: DateRange,
    metric: CostColumn,
    tagKey: string,
    grain: Grain = 'monthly',
  ): Promise<readonly TagGroupRow[]> {
    const results = await this.eachConnection((connection) =>
      this.provider.queryCostsByTag(connection, range, metric, tagKey, grain),
    )

    const merged = new Map<string, TagGroupRow>()
    for (const row of results.flat()) {
      const key = `${row.period}|${row.groupValue ?? ''}`
      const existing = merged.get(key)
      merged.set(key, existing ? { ...existing, cost: existing.cost + row.cost } : row)
    }

    return [...merged.values()]
  }

  async totalCost(range: DateRange, metric: CostColumn): Promise<number> {
    const result = await this.queryCosts({
      range,
      metric,
      grain: 'monthly',
      groupBy: [],
      filters: [],
    })
    return result.rows.reduce((sum, row) => sum + row.cost, 0)
  }

  /**
   * Tag coverage from the live API.
   *
   * Cost Explorer can answer "how much cost carries this tag" by grouping on it,
   * which is the number that drives the target. It cannot answer "which
   * resources are untagged" beyond 14 days, because resource-level data does not
   * exist further back. That limit is reported rather than papered over — an
   * empty offenders table reads as "nothing to fix", which is the opposite of
   * the truth.
   */
  async tagCoverage(
    range: DateRange,
    metric: CostColumn,
    requiredTags: readonly string[],
  ): Promise<CoverageReport> {
    const perTag = await Promise.all(
      requiredTags.map(async (tagKey) => {
        const rows = await this.queryCostsByTag(range, metric, tagKey, 'monthly')
        let covered = 0
        let uncovered = 0
        for (const row of rows) {
          if (row.groupValue === null) uncovered += row.cost
          else covered += row.cost
        }
        return { tagKey, coveredCost: covered, uncoveredCost: uncovered } satisfies TagCoverage
      }),
    )

    const totalCost = perTag[0] ? perTag[0].coveredCost + perTag[0].uncoveredCost : 0

    // Cost Explorer cannot express "carries every required tag" in one query, so
    // the strictest single tag is the closest honest bound rather than a
    // fabricated intersection.
    const fullyTaggedCost = perTag.length > 0 ? Math.min(...perTag.map((t) => t.coveredCost)) : 0

    const resourceWindow = this.provider.capabilities().resourceLevelDays
    const daysRequested = Math.round(
      (Date.parse(`${range.end}T00:00:00Z`) - Date.parse(`${range.start}T00:00:00Z`)) / 86_400_000,
    )

    return {
      totalCost,
      fullyTaggedCost,
      byTag: perTag,
      worstOffenders: [],
      resourceDetailUnavailable:
        resourceWindow !== null && daysRequested > resourceWindow
          ? `Cost Explorer keeps resource-level data for ${resourceWindow} days; this range covers ${daysRequested}. ` +
            'Per-resource offenders need a FOCUS data export.'
          : 'Per-resource offenders require a FOCUS data export, which is not configured.',
    }
  }

  async listBudgets(): Promise<readonly Budget[]> {
    const results = await Promise.all(
      this.options.connections.map(async (connection) => {
        const accountId = accountIdFrom(connection)
        if (!accountId) return []
        try {
          return await listAwsBudgets(
            connection,
            accountId,
            this.options.hubRoleArn ?? undefined,
          )
        } catch (error) {
          // One account lacking budgets:DescribeBudgets must not blank the page
          // for every other account.
          if (error instanceof ProviderError && error.kind === 'forbidden') return []
          throw error
        }
      }),
    )

    return results.flat()
  }

  async listAnomalies(): Promise<readonly Anomaly[]> {
    const end = new Date()
    const start = new Date(end.getTime() - 90 * 86_400_000)
    const range = { start: iso(start), end: iso(end) }

    const results = await this.eachConnection((connection) =>
      this.provider.listAnomalies(connection, range),
    )

    return results.flat().sort((a, b) => b.startDate.localeCompare(a.startDate))
  }

  /**
   * Merged across connections.
   *
   * Inventories concatenate; period metrics are summed, because coverage across
   * an organization is a property of the whole estate rather than an average of
   * per-account ratios. Averaging ratios would let a tiny account with 0%
   * coverage drag the number down as hard as the one carrying the spend.
   */
  async commitments(range: DateRange, grain: Grain = 'monthly'): Promise<CommitmentReport> {
    const reports = await this.eachConnection((connection) =>
      this.provider.commitments(connection, range, grain),
    )

    const commitments = reports.flatMap((r) => r.commitments)
    const recommendations = reports.flatMap((r) => r.recommendations ?? [])
    const unavailable = [...new Set(reports.map((r) => r.unavailable).filter(Boolean))]

    // Sum the amounts and recompute the ratios from them.
    //
    // This used to reconstruct each denominator by inverting the ratio it came
    // from, which divides by zero at 100% utilization: `unused / (1 - 1)`. A
    // fully-used Savings Plan therefore reported no commitment at all, and the
    // month showed a blank utilization beside real savings. Only live data hit
    // it — the seeded estate never reaches 100%.
    //
    // Ratios cannot be merged. The amounts they were computed from can.
    const merged = new Map<
      string,
      { unused: number; uncovered: number; savings: number; covered: number; committed: number }
    >()

    for (const report of reports) {
      for (const period of report.periods) {
        const acc = merged.get(period.period) ?? {
          unused: 0,
          uncovered: 0,
          savings: 0,
          covered: 0,
          committed: 0,
        }
        acc.unused += period.unusedCommitment
        acc.uncovered += period.uncoveredOnDemand
        acc.savings += period.savings
        acc.covered += period.coveredAmount
        acc.committed += period.committedAmount
        merged.set(period.period, acc)
      }
    }

    const periods = [...merged.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([period, acc]) => {
        const eligible = acc.covered + acc.uncovered
        const used = Math.max(0, acc.committed - acc.unused)
        return {
          period,
          ...(eligible > 0 ? { coverage: acc.covered / eligible } : {}),
          ...(acc.committed > 0 ? { utilization: used / acc.committed } : {}),
          unusedCommitment: acc.unused,
          uncoveredOnDemand: acc.uncovered,
          savings: acc.savings,
          committedAmount: acc.committed,
          coveredAmount: acc.covered,
        }
      })

    return {
      commitments: commitments.sort(
        (a, b) => a.endDate.localeCompare(b.endDate) || b.monthlyCommitment - a.monthlyCommitment,
      ),
      periods,
      ...(recommendations.length > 0
        ? { recommendations: [...recommendations].sort((a, b) => b.monthlySavings - a.monthlySavings) }
        : {}),
      ...(unavailable[0] ? { unavailable: unavailable[0] } : {}),
    }
  }

  /**
   * Merged across connections.
   *
   * Cost Optimization Hub already aggregates the whole organization when read
   * from the management account, so the usual case is one connection returning
   * everything. Fanning out still merges correctly for a deployment that lists
   * member accounts instead.
   */
  async optimizations(): Promise<OptimizationReport> {
    const reports = await this.eachConnection((connection) =>
      this.provider.optimizations(connection),
    )

    const unavailable = [...new Set(reports.map((r) => r.unavailable).filter(Boolean))]

    return {
      optimizations: reports
        .flatMap((r) => r.optimizations)
        .sort((a, b) => b.monthlySavings - a.monthlySavings),
      currency: singleCurrency(reports.map((r) => r.currency)),
      ...(unavailable[0] ? { unavailable: unavailable[0] } : {}),
    }
  }

  async getMeta(): Promise<SourceMeta> {
    const months = this.options.historyMonths ?? this.provider.capabilities().maxHistoryMonths
    const end = new Date()
    const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - (months - 1), 1))

    return {
      startDate: iso(start),
      endDate: iso(end),
      currency: 'USD',
      generatedFor: this.options.connections.map((c) => c.displayName).join(', '),
      rowCount: 0,
      isSeed: false,
      providerId: 'aws',
      apiSpendUsd: this.options.budget.spentUsd,
    }
  }

  private async eachConnection<T>(fn: (connection: Connection) => Promise<T>): Promise<T[]> {
    if (this.options.connections.length === 0) {
      throw new ProviderError('unauthenticated', 'No AWS connection is configured.')
    }
    return Promise.all(this.options.connections.map(fn))
  }
}

/**
 * The one currency every connection agreed on, or a refusal.
 *
 * Merging sums amounts across accounts, which only means anything if they share
 * a unit. This used to take the first connection's currency and label the sum
 * with it, so a KRW subsidiary merged with a USD parent produced a figure that
 * was neither, under a symbol belonging to one of them — no error, nothing on
 * screen. Converting is not an option either: this tool has no FX rate, and
 * inventing one would put a made-up number where a real one is expected.
 *
 * Refusing names both currencies, because the point of the message is to make
 * the misconfigured connection findable.
 */
function singleCurrency(currencies: readonly string[]): string {
  const distinct = [...new Set(currencies.filter(Boolean))]

  if (distinct.length > 1) {
    throw new ProviderError(
      'unsupported',
      `These connections bill in different currencies (${distinct.join(', ')}), and this tool ` +
        'has no exchange rate to combine them with. Configure one currency per deployment, ' +
        'or query the accounts separately.',
    )
  }

  return distinct[0] ?? 'USD'
}

/** Sum rows sharing a period and group key. */
function mergeRows(rows: readonly FocusResultRow[]): FocusResultRow[] {
  const merged = new Map<string, FocusResultRow>()

  for (const row of rows) {
    const key = `${row.period}|${Object.entries(row.groups).sort().map(([k, v]) => `${k}=${v}`).join('&')}`
    const existing = merged.get(key)
    merged.set(key, existing ? { ...existing, cost: existing.cost + row.cost } : row)
  }

  return [...merged.values()].sort((a, b) => a.period.localeCompare(b.period))
}

/** Keep the largest `limit` groups; fold the rest into a single "Other" bucket. */
function topN(
  rows: readonly FocusResultRow[],
  groupBy: readonly DimensionColumn[],
  limit: number,
): FocusResultRow[] {
  if (groupBy.length === 0) return [...rows]

  const keyOf = (row: FocusResultRow) => groupBy.map((c) => row.groups[c] ?? '').join(' ')
  const totals = new Map<string, number>()
  for (const row of rows) totals.set(keyOf(row), (totals.get(keyOf(row)) ?? 0) + row.cost)

  const kept = new Set(
    [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([k]) => k),
  )
  if (kept.size === totals.size) return [...rows]

  const merged = new Map<string, FocusResultRow>()
  for (const row of rows) {
    const groups = kept.has(keyOf(row))
      ? row.groups
      : Object.fromEntries(groupBy.map((c, i) => [c, i === 0 ? 'Other' : '']))
    const key = `${row.period}|${Object.values(groups).join('|')}`
    const existing = merged.get(key)
    merged.set(key, existing ? { ...existing, cost: existing.cost + row.cost } : { ...row, groups })
  }

  return [...merged.values()]
}

/** Member-account roles are `arn:aws:iam::<account>:role/<name>`. */
function accountIdFrom(connection: Connection): string | null {
  if (!connection.roleArn) return null
  const parts = connection.roleArn.split(':')
  return parts[4] ?? null
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10)
}
