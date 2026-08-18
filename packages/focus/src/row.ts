import { z } from 'zod'
import {
  CHARGE_CATEGORIES,
  COMMITMENT_DISCOUNT_STATUSES,
  COMMITMENT_DISCOUNT_TYPES,
  SERVICE_CATEGORIES,
} from './columns'

/**
 * A single FOCUS 1.2 charge record, as this project models it.
 *
 * Adapters produce these and nothing else. If a provider concept cannot be
 * expressed here, the fix is to extend FOCUS coverage — never to leak a
 * provider-shaped field downstream.
 */
export const focusRowSchema = z.object({
  // Billing hierarchy
  BillingAccountId: z.string().min(1),
  BillingAccountName: z.string(),
  SubAccountId: z.string(),
  SubAccountName: z.string(),

  // Period. Half-open [start, end).
  BillingPeriodStart: z.iso.date(),
  BillingPeriodEnd: z.iso.date(),
  ChargePeriodStart: z.iso.date(),
  ChargePeriodEnd: z.iso.date(),

  // Amounts, all in BillingCurrency.
  BilledCost: z.number(),
  EffectiveCost: z.number(),
  ListCost: z.number(),
  ContractedCost: z.number(),
  BillingCurrency: z.string().length(3),

  // What was bought
  ServiceName: z.string().min(1),
  ServiceCategory: z.enum(SERVICE_CATEGORIES),
  SkuId: z.string(),
  ChargeCategory: z.enum(CHARGE_CATEGORIES),
  ChargeDescription: z.string(),

  // Where it ran
  RegionId: z.string(),
  RegionName: z.string(),

  // What it ran on
  ResourceId: z.string(),
  ResourceName: z.string(),
  ResourceType: z.string(),

  // Consumption
  PricingQuantity: z.number(),
  PricingUnit: z.string(),

  // Commitments
  CommitmentDiscountId: z.string().nullable(),
  CommitmentDiscountType: z.enum(COMMITMENT_DISCOUNT_TYPES).nullable(),
  CommitmentDiscountStatus: z.enum(COMMITMENT_DISCOUNT_STATUSES).nullable(),

  // Provenance
  ProviderName: z.string().min(1),
  PublisherName: z.string(),
  InvoiceIssuerName: z.string(),

  /** Resource tags. Keys are provider-normalized (lower-cased, prefix-stripped). */
  Tags: z.record(z.string(), z.string()),
})

export type FocusRow = z.infer<typeof focusRowSchema>

/**
 * Validate a batch, separating good rows from bad instead of throwing on the
 * first failure. A single malformed row in a month of billing data should not
 * cost you the whole month.
 */
export function parseFocusRows(input: readonly unknown[]): {
  readonly rows: readonly FocusRow[]
  readonly errors: readonly { index: number; message: string }[]
} {
  const rows: FocusRow[] = []
  const errors: { index: number; message: string }[] = []

  input.forEach((candidate, index) => {
    const result = focusRowSchema.safeParse(candidate)
    if (result.success) {
      rows.push(result.data)
    } else {
      errors.push({ index, message: z.prettifyError(result.error) })
    }
  })

  return { rows, errors }
}
