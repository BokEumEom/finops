import type { Client, InValue } from '@libsql/client'
import type { FocusRow } from '@finops/focus'
import { SCHEMA_STATEMENTS } from '../schema'

const COLUMNS = [
  'billing_account_id', 'billing_account_name', 'sub_account_id', 'sub_account_name',
  'billing_period_start', 'billing_period_end', 'charge_period_start', 'charge_period_end',
  'billed_cost', 'effective_cost', 'list_cost', 'contracted_cost', 'billing_currency',
  'service_name', 'service_category', 'sku_id', 'charge_category', 'charge_description',
  'region_id', 'region_name', 'resource_id', 'resource_name', 'resource_type',
  'pricing_quantity', 'pricing_unit', 'commitment_discount_id', 'commitment_discount_type',
  'commitment_discount_status', 'provider_name', 'publisher_name', 'invoice_issuer_name',
  'tag_team', 'tag_service', 'tag_env', 'tags_json',
] as const

/** Rows per INSERT. SQLite's default variable ceiling is 32766; 35 columns × 500 fits. */
const CHUNK_SIZE = 500

export async function createSchema(client: Client): Promise<void> {
  for (const statement of SCHEMA_STATEMENTS) {
    await client.execute(statement)
  }
}

export async function truncate(client: Client): Promise<void> {
  for (const table of ['focus_charge', 'budget', 'anomaly', 'commitment', 'dataset_meta']) {
    await client.execute(`DELETE FROM ${table}`)
  }
}

export async function insertCharges(client: Client, rows: readonly FocusRow[]): Promise<void> {
  const placeholders = `(${COLUMNS.map(() => '?').join(', ')})`

  for (let offset = 0; offset < rows.length; offset += CHUNK_SIZE) {
    const chunk = rows.slice(offset, offset + CHUNK_SIZE)
    const args: InValue[] = []
    for (const row of chunk) args.push(...toArgs(row))

    await client.execute({
      sql:
        `INSERT INTO focus_charge (${COLUMNS.join(', ')}) VALUES ` +
        chunk.map(() => placeholders).join(', '),
      args,
    })
  }
}

function toArgs(row: FocusRow): InValue[] {
  return [
    row.BillingAccountId, row.BillingAccountName, row.SubAccountId, row.SubAccountName,
    row.BillingPeriodStart, row.BillingPeriodEnd, row.ChargePeriodStart, row.ChargePeriodEnd,
    row.BilledCost, row.EffectiveCost, row.ListCost, row.ContractedCost, row.BillingCurrency,
    row.ServiceName, row.ServiceCategory, row.SkuId, row.ChargeCategory, row.ChargeDescription,
    row.RegionId, row.RegionName, row.ResourceId, row.ResourceName, row.ResourceType,
    row.PricingQuantity, row.PricingUnit, row.CommitmentDiscountId, row.CommitmentDiscountType,
    row.CommitmentDiscountStatus, row.ProviderName, row.PublisherName, row.InvoiceIssuerName,
    row.Tags['team'] ?? null, row.Tags['service'] ?? null, row.Tags['env'] ?? null,
    JSON.stringify(row.Tags),
  ]
}

export async function insertBudgets(
  client: Client,
  budgets: readonly {
    id: string
    name: string
    scope: string
    scopeValue: string
    monthlyLimit: number
  }[],
): Promise<void> {
  for (const b of budgets) {
    await client.execute({
      sql: 'INSERT INTO budget (id, name, scope, scope_value, monthly_limit) VALUES (?, ?, ?, ?, ?)',
      args: [b.id, b.name, b.scope, b.scopeValue, b.monthlyLimit],
    })
  }
}

export async function insertCommitments(
  client: Client,
  commitments: readonly {
    id: string
    type: string
    category: string
    scope: string
    paymentOption: string
    quantity?: number
    monthlyCommitment: number
    hourlyCommitment?: number
    startDate: string
    endDate: string
    region?: string
    accountId?: string
  }[],
): Promise<void> {
  for (const c of commitments) {
    await client.execute({
      sql:
        'INSERT INTO commitment (id, type, category, scope, payment_option, quantity, ' +
        'monthly_commitment, hourly_commitment, start_date, end_date, region, account_id) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      args: [
        c.id,
        c.type,
        c.category,
        c.scope,
        c.paymentOption,
        c.quantity ?? null,
        c.monthlyCommitment,
        c.hourlyCommitment ?? null,
        c.startDate,
        c.endDate,
        c.region ?? null,
        c.accountId ?? null,
      ],
    })
  }
}

export async function insertAnomalies(
  client: Client,
  anomalies: readonly {
    id: string
    detectedOn: string
    startDate: string
    endDate: string
    accountName: string
    serviceName: string
    impact: number
    baseline: number
    cause: string
  }[],
): Promise<void> {
  for (const a of anomalies) {
    await client.execute({
      sql:
        'INSERT INTO anomaly (id, detected_on, start_date, end_date, account_name, service_name, impact, baseline, cause)' +
        ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      args: [
        a.id, a.detectedOn, a.startDate, a.endDate,
        a.accountName, a.serviceName, a.impact, a.baseline, a.cause,
      ],
    })
  }
}

export async function insertMeta(
  client: Client,
  meta: Readonly<Record<string, string>>,
): Promise<void> {
  for (const [key, value] of Object.entries(meta)) {
    await client.execute({
      sql: 'INSERT OR REPLACE INTO dataset_meta (key, value) VALUES (?, ?)',
      args: [key, value],
    })
  }
}
