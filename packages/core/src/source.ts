import type { CostColumn, DateRange, DimensionColumn, FocusQuery, FocusResultSet, Grain } from '@finops/focus'
import type { CommitmentReport } from './commitment'
import type { OptimizationReport } from './optimization'
import type { Anomaly, Budget, DimensionValue } from './provider/types'

/** Cost that carries a given tag key, and cost that does not. */
export interface TagCoverage {
  readonly tagKey: string
  readonly coveredCost: number
  readonly uncoveredCost: number
}

export interface UncoveredResource {
  readonly resourceName: string
  readonly resourceId: string
  readonly accountName: string
  readonly serviceName: string
  readonly cost: number
  readonly missingTags: readonly string[]
}

export interface CoverageReport {
  readonly totalCost: number
  readonly fullyTaggedCost: number
  readonly byTag: readonly TagCoverage[]
  readonly worstOffenders: readonly UncoveredResource[]
  /**
   * Set when the source could not produce resource-level detail.
   *
   * Cost Explorer only exposes resource-level data for the last 14 days, so a
   * 90-day coverage report can rank tags but not resources. Saying so beats an
   * empty table that reads as "nothing to fix".
   */
  readonly resourceDetailUnavailable?: string
}

export interface TagGroupRow {
  readonly period: string
  readonly groupValue: string | null
  readonly cost: number
}

export interface SourceMeta {
  readonly startDate: string
  readonly endDate: string
  readonly currency: string
  readonly generatedFor: string
  readonly rowCount: number
  /** True while running on synthetic data. Surfaced in the UI and over MCP. */
  readonly isSeed: boolean
  readonly providerId: string
  /** Live-API spend incurred so far this process, in USD. */
  readonly apiSpendUsd?: number
}

/**
 * Everything a page or MCP tool can ask for cost data.
 *
 * Both the seeded store and a live cloud provider satisfy this, which is what
 * lets the entire UI stay ignorant of where its numbers came from — swapping the
 * seed for a real AWS account changes one factory function and nothing else.
 */
export interface CostSource {
  queryCosts(query: FocusQuery): Promise<FocusResultSet>

  listDimensionValues(
    column: DimensionColumn,
    range: DateRange,
    limit?: number,
  ): Promise<readonly DimensionValue[]>

  queryCostsByTag(
    range: DateRange,
    metric: CostColumn,
    tagKey: string,
    grain?: Grain,
  ): Promise<readonly TagGroupRow[]>

  totalCost(range: DateRange, metric: CostColumn): Promise<number>

  tagCoverage(
    range: DateRange,
    metric: CostColumn,
    requiredTags: readonly string[],
  ): Promise<CoverageReport>

  listBudgets(): Promise<readonly Budget[]>

  listAnomalies(): Promise<readonly Anomaly[]>

  /**
   * Commitment inventory, coverage, utilization, and loss structure.
   *
   * Returns a report with `unavailable` set rather than throwing when a provider
   * can answer some of it and not the rest — a partial commitment picture is
   * still worth showing, and "we could not read your reservations" is a more
   * useful screen than an error page.
   */
  commitments(range: DateRange, grain?: Grain): Promise<CommitmentReport>

  /**
   * Workload recommendations — what to stop running, rather than what to pay
   * less for. Takes no range: a recommendation is about the estate as it is now,
   * not about a window of history.
   */
  optimizations(): Promise<OptimizationReport>

  getMeta(): Promise<SourceMeta>
}
