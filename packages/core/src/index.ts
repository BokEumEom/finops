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
} from './commitment'
export type {
  Commitment,
  CommitmentCategory,
  CommitmentPeriod,
  CommitmentReport,
  CommitmentState,
  ExpiryGroup,
  ExpiryImpact,
  LossSummary,
  MonthlyRates,
  PaymentOption,
} from './commitment'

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
