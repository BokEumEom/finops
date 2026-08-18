export { AwsCostProvider } from './adapter'
export type { AwsProviderOptions } from './adapter'
export { AwsCostSource } from './source'
export type { AwsSourceOptions } from './source'
export { listAwsBudgets } from './budgets'
export { listPurchaseRecommendations } from './recommendations'
export {
  assumeMemberRole,
  resolveHostCredentials,
  resolveHubStrategy,
  toProviderError,
  __resetCredentialCache,
} from './credentials'
export type { CredentialContext, HubStrategy } from './credentials'
export {
  DIMENSION_BY_COLUMN,
  METRIC_BY_COLUMN,
  parseAmount,
  stripTagPrefix,
  toChargeCategory,
  toCostExplorerDimension,
  toCostExplorerGranularity,
  toPeriod,
  toServiceCategory,
} from './mapping'

export const PROVIDER_ID = 'aws' as const
