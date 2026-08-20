export { SHARED_COST_STRATEGIES, allocate } from './allocation'
export type {
  AllocationInput,
  AllocationLine,
  AllocationResult,
  SharedCostStrategy,
} from './allocation'

export {
  COST_EXPLORER_REQUEST_USD,
  DEFAULT_BUDGET_CEILING_USD,
  budgetFromEnv,
  createApiBudget,
} from './api-budget'
export type { ApiBudget, ApiBudgetOptions } from './api-budget'

export {
  EXPIRY_WARNING_DAYS,
  averageRatio,
  commitmentState,
  daysUntil,
  expiryImpact,
  groupByExpiry,
  monthlyRate,
  nonRenewalImpact,
  recentMonthlyRates,
  summarizeLoss,
  summarizeRecommendations,
} from './commitment'
export type {
  Commitment,
  CommitmentCategory,
  CommitmentGap,
  CommitmentPeriod,
  CommitmentReport,
  CommitmentState,
  ExpiryGroup,
  ExpiryImpact,
  LossSummary,
  MonthlyRates,
  PaymentOption,
  PurchaseRecommendation,
} from './commitment'

export { redistributeCommitmentWaste } from './commitment-share'
export type { CommitmentBenefit, WasteRedistribution, WasteShare } from './commitment-share'

export { explainChange, foldContributions, periodChanges } from './change'
export type { ChangeBreakdown, Contribution, PeriodChange, PeriodTotal } from './change'

export { MIN_ELASTICITY_PERIODS, MIN_ELASTICITY_FIT, measureElasticity } from './elasticity'
export type { Elasticity, ElasticityPoint, ElasticityPosture } from './elasticity'

export { detectHost } from './host'
export type { HostInfo, HostPlatform } from './host'

export { ProviderError } from './provider/types'
export type {
  Anomaly,
  Budget,
  Connection,
  ConnectionHealth,
  CostProvider,
  DimensionValue,
  ForecastPoint,
  ProviderCapabilities,
  ProviderErrorKind,
  ProviderId,
} from './provider/types'

export type {
  CostSource,
  CoverageReport,
  SourceMeta,
  TagCoverage,
  TagGroupRow,
  UncoveredResource,
} from './source'

export { unitEconomics } from './unit-economics'
export type {
  BusinessMetric,
  BusinessMetricPoint,
  MetricAggregation,
  PeriodCost,
  UnitEconomicsOptions,
  UnitEconomicsPeriod,
  UnitEconomicsReport,
} from './unit-economics'

export { applyMapping, resolveEntity } from './mapping'
export type {
  MappedEntity,
  MappedRow,
  MappingOutcome,
  MappingRule,
  MatchKind,
  ResolveQuery,
  ResolvedEntity,
} from './mapping'

export { MOVER_FLOOR } from './materiality'

export { buildDigest } from './digest'
export type {
  Digest,
  DigestAnomaly,
  DigestBudget,
  DigestInput,
  DigestMover,
  DigestPeriod,
  DigestUnitCost,
  DigestUnitCostInput,
} from './digest'

export { QUICK_WIN_EFFORTS, quickWins, summarizeOptimizations } from './optimization'
export type {
  ActionSummary,
  ImplementationEffort,
  Optimization,
  OptimizationAction,
  OptimizationReport,
  OptimizationSummary,
} from './optimization'

export { buildFindings } from './findings'
export type { Finding, FindingBasis, FindingCode, FindingsInput } from './findings'
