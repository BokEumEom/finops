import 'server-only'
import type { ApiBudget, Connection, CostSource } from '@finops/core'
import {
  checkConnections,
  createCostSource,
  createSeedSource,
  type ConnectionStatus,
} from '@finops/registry'
import { readAwsConfig } from './aws-config'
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
}

let cached: ResolvedSource | null = null

export function resolveSource(): ResolvedSource {
  if (cached) return cached

  const aws = readAwsConfig()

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
      fallbackReason: aws.reason,
      connections: [],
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
  }
  return cached
}

export function getSource(): CostSource {
  return resolveSource().source
}

/** Test seam. Nothing in the app should call this. */
export function __resetSource(): void {
  cached = null
}
