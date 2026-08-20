import 'server-only'
import { cache } from 'react'
import { detectHost, type ApiBudget, type Connection, type CostSource, type HostInfo } from '@finops/core'
import {
  checkConnections,
  createCostSource,
  createSeedSource,
  type ConnectionStatus,
} from '@finops/registry'
import { readAwsConfig } from './aws-config'
import { readAzureConfig } from './azure-config'
import { withCache } from './cached-source'

/**
 * Decide where the numbers come from.
 *
 * One rule: use AWS if it is configured, otherwise the seeded dataset. Seed mode
 * is not a degraded state — it is the contributor and demo path, and it stays
 * supported permanently. What is never acceptable is running on seed data
 * without saying so, which is why `SourceMeta.isSeed` reaches both the UI banner
 * and the MCP `finops_list_connections` tool.
 *
 * This module reaches the registry rather than a provider package directly. The
 * lint boundary enforces that, which is what keeps "adding Azure touches no
 * screen" a checkable claim instead of an intention.
 */
export interface ResolvedSource {
  readonly source: CostSource
  readonly isSeed: boolean
  /** Why seed mode is active, when it is. Shown on the Connections page. */
  readonly fallbackReason?: string
  readonly budget?: ApiBudget
  readonly connections: readonly Connection[]
  readonly checkAll?: () => Promise<readonly ConnectionStatus[]>
  /**
   * Where this is running, and therefore how it gets credentials.
   *
   * Surfaced because the Connections page used to state "OIDC federation"
   * unconditionally, which is true only on Vercel. On ECS or a laptop it named a
   * mechanism that was not in use, which is worse than saying nothing when the
   * screen exists to diagnose credential problems.
   */
  readonly host: HostInfo
  /** True when a hub role is configured, so there is an extra hop to explain. */
  readonly usesHubRole: boolean
}

let cached: ResolvedSource | null = null

export function resolveSource(): ResolvedSource {
  if (cached) return cached

  const aws = readAwsConfig()
  const azure = readAzureConfig()

  /**
   * AWS first, then Azure, then the seed.
   *
   * One provider at a time, and deliberately: every figure on every screen is a
   * single number, and a deployment reading two clouds would have to add
   * amounts in two currencies under two billing calendars to produce it. The
   * cross-provider view is a real feature and it is not this one — FOCUS is
   * what makes it possible later, and pretending it works now would produce
   * totals nobody could reconcile with either invoice.
   */
  if (!aws.configured && azure.configured) {
    const { source, budget, provider } = createCostSource({
      providerId: 'azure',
      connections: azure.config.connections,
      budgetCeilingUsd: 0,
      azure: {
        tenantId: azure.config.tenantId,
        clientId: azure.config.clientId,
        clientSecret: azure.config.clientSecret,
        costColumn: azure.config.costColumn,
      },
    })

    cached = {
      source: withCache(source, 'azure'),
      isSeed: false,
      budget,
      connections: azure.config.connections,
      checkAll: () => checkConnections(provider, azure.config.connections),
      host: detectHost(),
      usesHubRole: false,
    }
    return cached
  }

  if (!aws.configured) {
    // A build with a provider configured leaves the 65 MB seed dataset out. If
    // the provider config is then broken at runtime — a typo in the accounts
    // JSON, say — falling back would open a database that was never shipped and
    // fail with "no such table". Name the actual problem instead.
    if (process.env['FINOPS_SEED_BUNDLED'] === 'false') {
      throw new Error(
        `Cloud provider configuration is invalid and this build has no seed dataset to fall back to. ${aws.reason} ` +
          'Fix the provider environment variables, or rebuild with FINOPS_FORCE_SEED=true to bundle the demo dataset.',
      )
    }

    cached = {
      source: createSeedSource(),
      isSeed: true,
      // Both reasons when both were attempted. "No AWS variables are set"
      // alone, on a deployment that set three of the four Azure ones, names
      // the wrong problem and sends somebody to the wrong file.
      fallbackReason: azure.configured ? aws.reason : `${aws.reason} ${azure.reason}`,
      connections: [],
      host: detectHost(),
      usesHubRole: false,
    }
    return cached
  }

  const { source, budget, provider } = createCostSource({
    providerId: 'aws',
    connections: aws.config.connections,
    budgetCeilingUsd: aws.config.budgetCeilingUsd,
    ...(aws.config.hubRoleArn ? { hubRoleArn: aws.config.hubRoleArn } : {}),
  })

  cached = {
    // Only the live source is wrapped. Caching a local SQLite read would add
    // staleness and a serialization round-trip in exchange for nothing.
    source: withCache(source, 'aws'),
    isSeed: false,
    budget,
    connections: aws.config.connections,
    checkAll: () => checkConnections(provider, aws.config.connections),
    host: detectHost(),
    usesHubRole: Boolean(aws.config.hubRoleArn),
  }
  return cached
}

export function getSource(): CostSource {
  return resolveSource().source
}

/**
 * Dataset metadata, resolved once per request.
 *
 * `getMeta` is the one call every page makes and several make twice — the page
 * context reads it for the date bounds, and a screen that also needs `asOf` or
 * `isSeed` reads it again. Against the seeded store that is a second SQLite
 * query for an answer that cannot have changed since the first.
 *
 * `React.cache` scopes the deduplication to a request, which is also the right
 * boundary for correctness: `apiSpendUsd` is a live counter, and one request
 * quoting two different values for it would be worse than either. Caching it
 * across requests would pin it at whatever it was first read as — the reason
 * `withCache` leaves `getMeta` alone.
 */
export const getSourceMeta = cache(() => getSource().getMeta())

/** Test seam. Nothing in the app should call this. */
export function __resetSource(): void {
  cached = null
}
