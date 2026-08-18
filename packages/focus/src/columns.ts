/**
 * The subset of FOCUS 1.2 columns this project models.
 *
 * FOCUS defines many more columns; we carry the ones needed for allocation,
 * reporting, and commitment analysis. Adding a column here is the only place a
 * new dimension needs to be declared — the store, query planner, and UI all read
 * from these definitions rather than hard-coding column names.
 *
 * @see https://focus.finops.org/focus-specification/
 */

/** Columns usable as a group-by or filter dimension. */
export const DIMENSION_COLUMNS = [
  'BillingAccountId',
  'BillingAccountName',
  'SubAccountId',
  'SubAccountName',
  'ServiceName',
  'ServiceCategory',
  'RegionId',
  'RegionName',
  'ResourceId',
  'ResourceName',
  'ResourceType',
  'ChargeCategory',
  'ChargeDescription',
  'CommitmentDiscountType',
  'CommitmentDiscountStatus',
  'PricingUnit',
  'SkuId',
  'ProviderName',
  'PublisherName',
  'InvoiceIssuerName',
] as const

export type DimensionColumn = (typeof DIMENSION_COLUMNS)[number]

/** Columns holding a monetary amount. See `metrics.ts` for which to default to. */
export const COST_COLUMNS = ['BilledCost', 'EffectiveCost', 'ListCost', 'ContractedCost'] as const

export type CostColumn = (typeof COST_COLUMNS)[number]

export type FocusColumn = DimensionColumn | CostColumn

/**
 * FOCUS `ServiceCategory` — a provider-neutral bucketing of services, and the
 * reason a cross-provider view can group "compute" without knowing whether the
 * row came from EC2 or Azure Virtual Machines.
 */
export const SERVICE_CATEGORIES = [
  'AI and Machine Learning',
  'Analytics',
  'Business Applications',
  'Compute',
  'Databases',
  'Developer Tools',
  'Identity',
  'Integration',
  'Internet of Things',
  'Management and Governance',
  'Media',
  'Migration',
  'Mobile',
  'Multicloud',
  'Networking',
  'Security',
  'Storage',
  'Web',
  'Other',
] as const

export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number]

/**
 * FOCUS `ChargeCategory`. `Usage` is the only category that represents consumption;
 * the rest must be excluded from unit-economics denominators or they double-count.
 */
export const CHARGE_CATEGORIES = ['Usage', 'Purchase', 'Tax', 'Credit', 'Adjustment'] as const

export type ChargeCategory = (typeof CHARGE_CATEGORIES)[number]

export const COMMITMENT_DISCOUNT_TYPES = ['Spend', 'Usage'] as const

export type CommitmentDiscountType = (typeof COMMITMENT_DISCOUNT_TYPES)[number]

export const COMMITMENT_DISCOUNT_STATUSES = ['Used', 'Unused'] as const

export type CommitmentDiscountStatus = (typeof COMMITMENT_DISCOUNT_STATUSES)[number]

/** Human-facing labels. Kept beside the definitions so they cannot drift apart. */
export const COLUMN_LABELS: Record<FocusColumn, string> = {
  BillingAccountId: 'Billing account ID',
  BillingAccountName: 'Billing account',
  SubAccountId: 'Account ID',
  SubAccountName: 'Account',
  ServiceName: 'Service',
  ServiceCategory: 'Service category',
  RegionId: 'Region ID',
  RegionName: 'Region',
  ResourceId: 'Resource ID',
  ResourceName: 'Resource',
  ResourceType: 'Resource type',
  ChargeCategory: 'Charge category',
  ChargeDescription: 'Charge description',
  CommitmentDiscountType: 'Commitment type',
  CommitmentDiscountStatus: 'Commitment status',
  PricingUnit: 'Pricing unit',
  SkuId: 'SKU',
  ProviderName: 'Provider',
  PublisherName: 'Publisher',
  InvoiceIssuerName: 'Invoice issuer',
  BilledCost: 'Billed cost',
  EffectiveCost: 'Effective cost',
  ListCost: 'List cost',
  ContractedCost: 'Contracted cost',
}

export function isDimensionColumn(value: string): value is DimensionColumn {
  return (DIMENSION_COLUMNS as readonly string[]).includes(value)
}

export function isCostColumn(value: string): value is CostColumn {
  return (COST_COLUMNS as readonly string[]).includes(value)
}
