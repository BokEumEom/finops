import type {
  CostColumn,
  DateRange,
  DimensionColumn,
  FocusQuery,
  FocusResultSet,
  Grain,
} from '@finops/focus'

/** One tag-grouped bucket. `groupValue: null` means the charge carried no such tag. */
export interface TagGroupRow {
  readonly period: string
  readonly groupValue: string | null
  readonly cost: number
}

export interface DimensionValue {
  readonly value: string
  readonly cost: number
}

export interface Budget {
  readonly id: string
  readonly name: string
  readonly scope: 'account' | 'team'
  readonly scopeValue: string
  readonly monthlyLimit: number
  readonly actual: number
  /** Straight-line projection to month end, based on elapsed days. */
  readonly forecast: number
}

export interface Anomaly {
  readonly id: string
  readonly detectedOn: string
  readonly startDate: string
  readonly endDate: string
  readonly accountName: string
  readonly serviceName: string
  readonly impact: number
  readonly baseline: number
  readonly cause: string
}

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
  /** Cost on rows carrying every required tag. */
  readonly fullyTaggedCost: number
  readonly byTag: readonly TagCoverage[]
  readonly worstOffenders: readonly UncoveredResource[]
}

export interface DatasetMeta {
  readonly startDate: string
  readonly endDate: string
  readonly currency: string
  readonly generatedFor: string
  readonly rowCount: number
  /** True while the dashboard is running on synthetic data. */
  readonly isSeed: boolean
}

/**
 * Everything the application can ask of persisted cost data.
 *
 * Deliberately narrow: the store aggregates and filters, and does nothing else.
 * Allocation, delta attribution, and forecasting live in `@finops/core` so they
 * are written once and stay identical across every store driver and provider.
 */
export interface CostStore {
  queryCosts(query: FocusQuery): Promise<FocusResultSet>

  listDimensionValues(
    column: DimensionColumn,
    range: DateRange,
    limit?: number,
  ): Promise<readonly DimensionValue[]>

  /**
   * Group by a tag key rather than a FOCUS column.
   *
   * Separate from `queryCosts` because a tag is not a FOCUS dimension — it is an
   * organization's own vocabulary layered on top. Keeping it out of `FocusQuery`
   * stops that vocabulary leaking into the provider contract, where it would
   * make every adapter responsible for tag semantics it cannot know.
   *
   * Rows with no value for the key are returned under `groupValue: null`, never
   * silently dropped: unallocated cost is the number allocation exists to expose.
   */
  queryCostsByTag(
    range: DateRange,
    metric: CostColumn,
    tagKey: string,
    grain?: Grain,
  ): Promise<readonly TagGroupRow[]>

  /** Sum of one metric over a range, ignoring grouping. */
  totalCost(range: DateRange, metric: CostColumn): Promise<number>

  tagCoverage(
    range: DateRange,
    metric: CostColumn,
    requiredTags: readonly string[],
  ): Promise<CoverageReport>

  listBudgets(): Promise<readonly Budget[]>

  listAnomalies(): Promise<readonly Anomaly[]>

  getMeta(): Promise<DatasetMeta>

  close(): Promise<void>
}
