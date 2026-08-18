import type { Dimension, Expression } from '@aws-sdk/client-cost-explorer'
import type { CostColumn, DimensionColumn, Filter, Grain } from '@finops/focus'
import { ProviderError } from '@finops/core'

/**
 * Cost Explorer ⇄ FOCUS translation.
 *
 * This file is the entire "AWS-ness" of the adapter. Everything downstream sees
 * FOCUS columns, which is why a second provider is a second file like this one
 * rather than a second dashboard.
 */

/**
 * FOCUS cost column → Cost Explorer metric.
 *
 * `EffectiveCost` maps to `NetAmortizedCost`, not to `AmortizedCost`: the "Net"
 * variants include enterprise discount program pricing, and omitting it
 * overstates what every team actually costs.
 */
export const METRIC_BY_COLUMN: Record<CostColumn, string> = {
  EffectiveCost: 'NetAmortizedCost',
  BilledCost: 'NetUnblendedCost',
  ListCost: 'UnblendedCost',
  ContractedCost: 'UnblendedCost',
}

/**
 * FOCUS dimension → Cost Explorer dimension key.
 *
 * A column absent from this map is one Cost Explorer cannot group by. The
 * adapter rejects it rather than silently returning an ungrouped total, which
 * would look like a working answer.
 */
export const DIMENSION_BY_COLUMN: Partial<Record<DimensionColumn, string>> = {
  ServiceName: 'SERVICE',
  SubAccountId: 'LINKED_ACCOUNT',
  SubAccountName: 'LINKED_ACCOUNT',
  RegionId: 'REGION',
  RegionName: 'REGION',
  ChargeCategory: 'RECORD_TYPE',
  ResourceId: 'RESOURCE_ID',
  PricingUnit: 'USAGE_TYPE',
  InvoiceIssuerName: 'INVOICING_ENTITY',
  CommitmentDiscountType: 'SAVINGS_PLAN_ARN',
  ProviderName: 'BILLING_ENTITY',
  PublisherName: 'BILLING_ENTITY',
}

export function toCostExplorerDimension(column: DimensionColumn): string {
  const dimension = DIMENSION_BY_COLUMN[column]
  if (!dimension) {
    throw new ProviderError(
      'unsupported',
      `Cost Explorer cannot group by "${column}". Groupable columns: ${Object.keys(DIMENSION_BY_COLUMN).join(', ')}.`,
    )
  }
  return dimension
}

/**
 * FOCUS filters → a Cost Explorer `Expression`.
 *
 * This did not exist. `FocusQuery.filters` is validated by the schema, honoured
 * by the SQLite store, and was **dropped on the floor** by this adapter — so a
 * filtered query returned unfiltered totals, with no error and no clue. Seed
 * mode filtered correctly, which meant the demo proved the feature worked while
 * production quietly answered a different question.
 *
 * An unmappable column throws, exactly as `toCostExplorerDimension` does for
 * group-by. Anything a provider cannot honour has to fail loudly: a filter that
 * is ignored still returns a plausible number.
 */
export function toCostExplorerFilter(filters: readonly Filter[]): Expression | undefined {
  if (filters.length === 0) return undefined

  const expressions: Expression[] = filters.map((filter) => {
    const dimensions: Expression = {
      Dimensions: {
        Key: toCostExplorerDimension(filter.column) as Dimension,
        Values: [...filter.values],
        MatchOptions: ['EQUALS'],
      },
    }
    return filter.operator === 'in' ? dimensions : { Not: dimensions }
  })

  // `And` needs at least two children; a lone `Dimensions` is a valid root.
  return expressions.length === 1 ? (expressions[0] as Expression) : { And: expressions }
}

export function toCostExplorerGranularity(grain: Grain): 'DAILY' | 'MONTHLY' {
  return grain === 'monthly' ? 'MONTHLY' : 'DAILY'
}

/**
 * Cost Explorer `RECORD_TYPE` → FOCUS `ChargeCategory`.
 *
 * AWS splits usage across several record types that all mean "consumption"
 * (`Usage`, `DiscountedUsage`, `SavingsPlanCoveredUsage`). FOCUS has one bucket
 * for that, and collapsing them here is what stops the same hour being counted
 * twice downstream.
 */
export function toChargeCategory(recordType: string): string {
  const normalized = recordType.toLowerCase()
  if (normalized.includes('credit')) return 'Credit'
  if (normalized.includes('refund')) return 'Adjustment'
  if (normalized.includes('tax')) return 'Tax'
  if (normalized.includes('fee') || normalized.includes('recurring') || normalized.includes('upfront')) {
    return 'Purchase'
  }
  return 'Usage'
}

/**
 * AWS service name → FOCUS `ServiceCategory`.
 *
 * Approximate on purpose. FOCUS 1.2 leaves categorisation to the provider and
 * AWS does not publish one through Cost Explorer, so this is a heuristic that
 * makes cross-provider grouping possible. It is not a source of truth, and it
 * is the first thing to replace when AWS exports the field via Data Exports.
 */
const CATEGORY_RULES: readonly (readonly [RegExp, string])[] = [
  [/lambda|ec2|compute|fargate|batch|lightsail|app runner|elastic kubernetes|elastic container/i, 'Compute'],
  [/rds|dynamodb|aurora|elasticache|documentdb|neptune|memorydb|timestream|keyspaces|redshift/i, 'Databases'],
  [/s3|simple storage|elastic block|efs|fsx|glacier|backup|storage gateway/i, 'Storage'],
  [/cloudfront|route ?53|vpc|direct connect|global accelerator|load balancing|api gateway|transit gateway/i, 'Networking'],
  [/athena|glue|emr|kinesis|opensearch|elasticsearch|quicksight|data ?pipeline|msk|lake formation/i, 'Analytics'],
  [/bedrock|sagemaker|comprehend|rekognition|textract|polly|transcribe|translate|forecast|personalize/i, 'AI and Machine Learning'],
  [/cloudwatch|cloudtrail|config|systems manager|organizations|control tower|service catalog|trusted advisor|cost explorer|budgets/i, 'Management and Governance'],
  [/iam|kms|secrets manager|guardduty|security hub|shield|waf|inspector|macie|certificate manager|cognito/i, 'Security'],
  [/sqs|sns|eventbridge|step functions|mq|appflow|app ?sync/i, 'Integration'],
  [/codebuild|codepipeline|codedeploy|codecommit|cloud9|cloudshell|x-ray|amplify/i, 'Developer Tools'],
  [/iot/i, 'Internet of Things'],
  [/elemental|ivs|media/i, 'Media'],
  [/savings plan|reserved/i, 'Other'],
]

export function toServiceCategory(serviceName: string): string {
  for (const [pattern, category] of CATEGORY_RULES) {
    if (pattern.test(serviceName)) return category
  }
  return 'Other'
}

/** Cost Explorer returns amounts as strings; a bad parse must be zero, never NaN. */
export function parseAmount(value: string | undefined): number {
  if (!value) return 0
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) ? parsed : 0
}

/**
 * Normalise a Cost Explorer period start to a FOCUS charge date.
 *
 * Monthly buckets come back as the first of the month, which is already the key
 * the rest of the system expects for a monthly grain.
 */
export function toPeriod(start: string | undefined, grain: Grain): string {
  if (!start) return ''
  return grain === 'monthly' ? start.slice(0, 7) : start.slice(0, 10)
}

/** Cost Explorer group keys arrive as `SERVICE$Amazon EC2`-style strings for tags. */
export function stripTagPrefix(key: string): string | null {
  const separator = key.indexOf('$')
  if (separator === -1) return key || null
  const value = key.slice(separator + 1)
  return value === '' ? null : value
}
