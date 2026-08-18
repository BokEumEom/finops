import type {
  CostColumn,
  DateRange,
  DimensionColumn,
  FocusQuery,
  FocusResultSet,
  Grain,
} from '@finops/focus'
import type { CommitmentReport } from '../commitment'

export type ProviderId = 'aws' | 'azure' | 'gcp' | 'oci'

/**
 * A configured account to read from.
 *
 * Deliberately holds no secret. `roleArn` and `externalId` are configuration —
 * useless without the federated identity that is allowed to assume the role — so
 * a leaked config file is not a leaked credential.
 */
export interface Connection {
  readonly id: string
  readonly providerId: ProviderId
  readonly displayName: string
  /** Role to assume in the member account. Empty means use the host identity directly. */
  readonly roleArn?: string
  /** Guards against the confused-deputy problem on cross-account assumption. */
  readonly externalId?: string
  readonly region?: string
}

/**
 * What a provider can actually answer.
 *
 * The planner reads this instead of assuming. Cost Explorer, for example, only
 * exposes resource-level detail for the last 14 days — a caller that asks for
 * three months of it should be told no, not handed a silently truncated answer.
 */
export interface ProviderCapabilities {
  readonly grains: readonly Grain[]
  /** Whether ResourceId is populated at all. */
  readonly resourceLevel: boolean
  /** How far back resource-level detail reaches. `null` means as far as history goes. */
  readonly resourceLevelDays: number | null
  readonly maxHistoryMonths: number
  readonly maxGroupByColumns: number
  readonly supportedColumns: ReadonlySet<DimensionColumn>
  readonly supportedMetrics: ReadonlySet<CostColumn>
  /** USD per query, so the planner can refuse to spend without saying so. */
  readonly costPerQueryUsd: number
  readonly features: {
    readonly anomalies: boolean
    readonly budgets: boolean
    readonly forecast: boolean
    readonly tagGrouping: boolean
    readonly commitments: boolean
  }
}

export interface ConnectionHealth {
  readonly ok: boolean
  readonly checkedAt: string
  /** Human-readable, and safe to show: never contains a credential or an ARN. */
  readonly message: string
  /** IAM actions the probe found missing, when it can tell. */
  readonly missingPermissions?: readonly string[]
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

export interface Budget {
  readonly id: string
  readonly name: string
  readonly scope: 'account' | 'team'
  readonly scopeValue: string
  readonly monthlyLimit: number
  readonly actual: number
  readonly forecast: number
}

export interface ForecastPoint {
  readonly period: string
  readonly value: number
  readonly lowerBound?: number
  readonly upperBound?: number
}

export interface DimensionValue {
  readonly value: string
  readonly cost: number
}

/**
 * The contract every cloud adapter implements.
 *
 * `queryCosts` is the whole extensibility story: it returns FOCUS-conformant
 * rows and nothing provider-shaped. An adapter is finished when it passes
 * `@finops/provider-conformance`.
 */
export interface CostProvider {
  readonly id: ProviderId
  readonly displayName: string

  capabilities(): ProviderCapabilities

  /** Cheap permission probe. Must not mutate anything and must not throw on denial. */
  checkConnection(connection: Connection): Promise<ConnectionHealth>

  queryCosts(connection: Connection, query: FocusQuery): Promise<FocusResultSet>

  listDimensionValues(
    connection: Connection,
    column: DimensionColumn,
    range: DateRange,
    limit?: number,
  ): Promise<readonly DimensionValue[]>

  /** Group by an organizational tag key. Untagged cost returns under `null`. */
  queryCostsByTag?(
    connection: Connection,
    range: DateRange,
    metric: CostColumn,
    tagKey: string,
    grain?: Grain,
  ): Promise<readonly { period: string; groupValue: string | null; cost: number }[]>

  listAnomalies?(connection: Connection, range: DateRange): Promise<readonly Anomaly[]>
  commitments?(connection: Connection, range: DateRange, grain?: Grain): Promise<CommitmentReport>
  listBudgets?(connection: Connection): Promise<readonly Budget[]>
  getForecast?(connection: Connection, query: FocusQuery): Promise<readonly ForecastPoint[]>
}

/** Errors a caller can act on, rather than a stack trace to guess at. */
export type ProviderErrorKind =
  | 'unauthenticated'
  | 'forbidden'
  | 'throttled'
  | 'unsupported'
  | 'budget_exceeded'
  | 'upstream'

export class ProviderError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    message: string,
    options?: { cause?: unknown; readonly missingPermissions?: readonly string[] },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined)
    this.name = 'ProviderError'
    this.missingPermissions = options?.missingPermissions
  }

  readonly missingPermissions: readonly string[] | undefined

  /** True when retrying the same call could plausibly succeed. */
  get retryable(): boolean {
    return this.kind === 'throttled' || this.kind === 'upstream'
  }
}
