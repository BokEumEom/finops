import {
  CostOptimizationHubClient,
  ListEnrollmentStatusesCommand,
  ListRecommendationsCommand,
  type Recommendation,
} from '@aws-sdk/client-cost-optimization-hub'
import type { AwsCredentialIdentity, AwsCredentialIdentityProvider } from '@aws-sdk/types'
import type {
  ImplementationEffort,
  Optimization,
  OptimizationAction,
  OptimizationReport,
} from '@finops/core'
import { toProviderError } from './credentials'

/**
 * Workload optimization from Cost Optimization Hub.
 *
 * One API rather than several, and deliberately: the Hub aggregates Compute
 * Optimizer's rightsizing, idle- and unattached-resource detection, and
 * modernization recommendations across every account in the organization, read
 * from the management account in one call. Fanning out per account per region —
 * `DescribeVolumes` and friends — would find the same unattached volumes and
 * would reintroduce exactly the multiplication removed from the cost path.
 *
 * It also costs nothing per request, unlike Cost Explorer, so none of this
 * touches the API budget.
 */

/** Global service, like Cost Explorer. Sending it elsewhere fails obscurely. */
const HUB_REGION = 'us-east-1'

/** A wide estate can return a lot; bound it rather than paging forever. */
const MAX_PAGES = 10
const PAGE_SIZE = 100

/**
 * Actions this screen reports.
 *
 * `PurchaseSavingsPlans` and `PurchaseReservedInstances` come back from the same
 * API and are dropped here. They are rate optimization, the Commitments screen
 * already reports them from Cost Explorer, and a reader adding one screen's
 * total to the other's would be counting the same dollars twice.
 */
const ACTION_BY_TYPE: Record<string, OptimizationAction> = {
  Delete: 'Delete',
  Stop: 'Stop',
  Rightsize: 'Rightsize',
  ScaleIn: 'ScaleIn',
  Upgrade: 'Upgrade',
  MigrateToGraviton: 'MigrateToGraviton',
}

const EFFORTS: readonly ImplementationEffort[] = ['VeryLow', 'Low', 'Medium', 'High', 'VeryHigh']

function toEffort(value: string | undefined): ImplementationEffort {
  return EFFORTS.includes(value as ImplementationEffort)
    ? (value as ImplementationEffort)
    : // Unknown effort is treated as the most expensive rather than the least, so
      // an unrecognised value cannot promote something into the quick-wins list.
      'VeryHigh'
}

function toOptimization(raw: Recommendation): Optimization | undefined {
  const action = raw.actionType ? ACTION_BY_TYPE[raw.actionType] : undefined
  if (action === undefined) return undefined

  const savings = raw.estimatedMonthlySavings ?? 0
  // A recommendation that saves nothing is noise on a page about saving money.
  if (savings <= 0) return undefined

  return {
    id: raw.recommendationId ?? `${raw.resourceId ?? 'unknown'}:${action}`,
    accountId: raw.accountId ?? '',
    region: raw.region ?? '',
    resourceId: raw.resourceId ?? raw.resourceArn ?? '',
    resourceType: raw.currentResourceType ?? '',
    action,
    ...(raw.currentResourceSummary ? { currentSummary: raw.currentResourceSummary } : {}),
    ...(raw.recommendedResourceSummary
      ? { recommendedSummary: raw.recommendedResourceSummary }
      : {}),
    monthlySavings: savings,
    monthlyCost: raw.estimatedMonthlyCost ?? 0,
    ...(raw.estimatedSavingsPercentage !== undefined
      ? { savingsRate: raw.estimatedSavingsPercentage / 100 }
      : {}),
    effort: toEffort(raw.implementationEffort),
    restartNeeded: raw.restartNeeded ?? false,
    // Absent means unknown, and unknown must not read as safe: `quickWins`
    // excludes anything it cannot confirm is reversible.
    rollbackPossible: raw.rollbackPossible ?? false,
    ...(raw.recommendationLookbackPeriodInDays !== undefined
      ? { lookbackDays: raw.recommendationLookbackPeriodInDays }
      : {}),
  }
}

export interface OptimizationQueryOptions {
  readonly credentials?: AwsCredentialIdentity | AwsCredentialIdentityProvider
}

export async function listOptimizations(
  options: OptimizationQueryOptions = {},
): Promise<OptimizationReport> {
  const client = new CostOptimizationHubClient({
    region: HUB_REGION,
    ...(options.credentials ? { credentials: options.credentials } : {}),
  })

  try {
    // Enrollment first. An unenrolled account returns an empty list, which is
    // indistinguishable from a clean estate — and "no waste found" is by far the
    // more expensive of the two misreadings.
    const enrollment = await client.send(new ListEnrollmentStatusesCommand({}))
    const active = (enrollment.items ?? []).some((item) => item.status === 'Active')

    if (!active) {
      return {
        optimizations: [],
        currency: 'USD',
        unavailable:
          'Cost Optimization Hub is not enabled for this account, so no workload recommendations ' +
          'can be read. Enabling it is free and takes effect within 24 hours; until then this ' +
          'screen is empty because nothing was asked, not because nothing was found.',
      }
    }

    const optimizations: Optimization[] = []
    let token: string | undefined
    let page = 0
    let currency = 'USD'

    do {
      const response = await client.send(
        new ListRecommendationsCommand({
          maxResults: PAGE_SIZE,
          ...(token ? { nextToken: token } : {}),
        }),
      )

      for (const raw of response.items ?? []) {
        if (raw.currencyCode) currency = raw.currencyCode
        const mapped = toOptimization(raw)
        if (mapped) optimizations.push(mapped)
      }

      token = response.nextToken
      page += 1
    } while (token && page < MAX_PAGES)

    return {
      optimizations: optimizations.sort((a, b) => b.monthlySavings - a.monthlySavings),
      currency,
      ...(token
        ? {
            unavailable:
              `More recommendations exist than the ${MAX_PAGES * PAGE_SIZE} read here. ` +
              'The largest savings are listed; the tail is not.',
          }
        : {}),
    }
  } catch (error) {
    const provider = toProviderError(error)

    // A missing permission is a configuration problem with a fix, not a failure
    // that should blank the page — the same treatment budgets and commitments get.
    if (provider.kind === 'forbidden') {
      return {
        optimizations: [],
        currency: 'USD',
        unavailable:
          'This deployment has not been granted cost-optimization-hub:ListRecommendations and ' +
          'cost-optimization-hub:ListEnrollmentStatuses, so workload recommendations cannot be read.',
      }
    }

    throw provider
  }
}
