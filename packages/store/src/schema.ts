import type { CostColumn, DimensionColumn } from '@finops/focus'

/**
 * SQLite/libSQL schema.
 *
 * One wide charge table rather than a star schema: at the volumes a single
 * organization produces, SQLite aggregates a few hundred thousand rows in
 * milliseconds, and the join-free shape keeps the query builder small enough to
 * audit. Rollup tables become worthwhile in M3, when real estates arrive.
 */
export const SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS focus_charge (
    id                          INTEGER PRIMARY KEY,
    billing_account_id          TEXT NOT NULL,
    billing_account_name        TEXT NOT NULL,
    sub_account_id              TEXT NOT NULL,
    sub_account_name            TEXT NOT NULL,
    billing_period_start        TEXT NOT NULL,
    billing_period_end          TEXT NOT NULL,
    charge_period_start         TEXT NOT NULL,
    charge_period_end           TEXT NOT NULL,
    billed_cost                 REAL NOT NULL,
    effective_cost              REAL NOT NULL,
    list_cost                   REAL NOT NULL,
    contracted_cost             REAL NOT NULL,
    billing_currency            TEXT NOT NULL,
    service_name                TEXT NOT NULL,
    service_category            TEXT NOT NULL,
    sku_id                      TEXT NOT NULL,
    charge_category             TEXT NOT NULL,
    charge_description          TEXT NOT NULL,
    region_id                   TEXT NOT NULL,
    region_name                 TEXT NOT NULL,
    resource_id                 TEXT NOT NULL,
    resource_name               TEXT NOT NULL,
    resource_type               TEXT NOT NULL,
    pricing_quantity            REAL NOT NULL,
    pricing_unit                TEXT NOT NULL,
    commitment_discount_id      TEXT,
    commitment_discount_type    TEXT,
    commitment_discount_status  TEXT,
    provider_name               TEXT NOT NULL,
    publisher_name              TEXT NOT NULL,
    invoice_issuer_name         TEXT NOT NULL,
    -- Required tags are promoted to columns so coverage and allocation queries
    -- stay index-friendly instead of doing JSON extraction per row.
    tag_team                    TEXT,
    tag_service                 TEXT,
    tag_env                     TEXT,
    tags_json                   TEXT NOT NULL
  )`,

  `CREATE INDEX IF NOT EXISTS idx_charge_period ON focus_charge (charge_period_start)`,
  `CREATE INDEX IF NOT EXISTS idx_charge_billing_period ON focus_charge (billing_period_start)`,
  `CREATE INDEX IF NOT EXISTS idx_charge_account ON focus_charge (sub_account_name, charge_period_start)`,
  `CREATE INDEX IF NOT EXISTS idx_charge_service ON focus_charge (service_name, charge_period_start)`,
  `CREATE INDEX IF NOT EXISTS idx_charge_team ON focus_charge (tag_team, charge_period_start)`,

  `CREATE TABLE IF NOT EXISTS budget (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    scope         TEXT NOT NULL,
    scope_value   TEXT NOT NULL,
    monthly_limit REAL NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS anomaly (
    id            TEXT PRIMARY KEY,
    detected_on   TEXT NOT NULL,
    start_date    TEXT NOT NULL,
    end_date      TEXT NOT NULL,
    account_name  TEXT NOT NULL,
    service_name  TEXT NOT NULL,
    impact        REAL NOT NULL,
    baseline      REAL NOT NULL,
    cause         TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS commitment (
    id                  TEXT PRIMARY KEY,
    type                TEXT NOT NULL,
    category            TEXT NOT NULL,
    scope               TEXT NOT NULL,
    payment_option      TEXT NOT NULL,
    quantity            INTEGER,
    monthly_commitment  REAL NOT NULL,
    hourly_commitment   REAL,
    start_date          TEXT NOT NULL,
    end_date            TEXT NOT NULL,
    region              TEXT,
    account_id          TEXT
  )`,

  `CREATE TABLE IF NOT EXISTS dataset_meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
]

/**
 * FOCUS column → SQL column.
 *
 * This map is the only place a FOCUS name becomes a SQL identifier. Because
 * every lookup goes through it and the keys are constrained by a zod enum
 * upstream, no caller-supplied string ever reaches the SQL text — values are
 * always bound as parameters.
 */
export const DIMENSION_SQL: Record<DimensionColumn, string> = {
  BillingAccountId: 'billing_account_id',
  BillingAccountName: 'billing_account_name',
  SubAccountId: 'sub_account_id',
  SubAccountName: 'sub_account_name',
  ServiceName: 'service_name',
  ServiceCategory: 'service_category',
  RegionId: 'region_id',
  RegionName: 'region_name',
  ResourceId: 'resource_id',
  ResourceName: 'resource_name',
  ResourceType: 'resource_type',
  ChargeCategory: 'charge_category',
  ChargeDescription: 'charge_description',
  CommitmentDiscountType: 'commitment_discount_type',
  CommitmentDiscountStatus: 'commitment_discount_status',
  PricingUnit: 'pricing_unit',
  SkuId: 'sku_id',
  ProviderName: 'provider_name',
  PublisherName: 'publisher_name',
  InvoiceIssuerName: 'invoice_issuer_name',
}

export const METRIC_SQL: Record<CostColumn, string> = {
  BilledCost: 'billed_cost',
  EffectiveCost: 'effective_cost',
  ListCost: 'list_cost',
  ContractedCost: 'contracted_cost',
}

/** Tag keys promoted to real columns. Anything else lives only in `tags_json`. */
export const PROMOTED_TAG_SQL: Record<string, string> = {
  team: 'tag_team',
  service: 'tag_service',
  env: 'tag_env',
}
