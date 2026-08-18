import {
  createApiBudget,
  COST_EXPLORER_REQUEST_USD,
  type ApiBudget,
  type Connection,
  type ConnectionHealth,
  type CostProvider,
  type CostSource,
  type ProviderId,
} from '@finops/core'
import { AwsCostProvider, AwsCostSource } from '@finops/provider-aws'
import { LibsqlCostStore } from '@finops/store'

/**
 * The composition root — the one place that knows which providers exist.
 *
 * Something has to wire an adapter to the application, and pretending otherwise
 * just scatters that knowledge. Concentrating it here keeps the guarantee that
 * matters intact: the UI and the app layer still cannot import a provider, so
 * adding Azure touches this file and no screen. The lint policy enforces exactly
 * that — `app/**` and `lib/**` may reach the registry, never a `provider-*`
 * package.
 */

export interface SourceRequest {
  readonly providerId: ProviderId
  readonly connections: readonly Connection[]
  readonly hubRoleArn?: string
  readonly budgetCeilingUsd: number
}

export interface ResolvedCostSource {
  readonly source: CostSource
  readonly budget: ApiBudget
  readonly provider: CostProvider
}

export interface ConnectionStatus {
  readonly connection: Connection
  readonly health: ConnectionHealth
}

/** Providers this build can talk to. Adding one is an entry here plus a package. */
const PROVIDER_IDS: readonly ProviderId[] = ['aws']

export function listProviderIds(): readonly ProviderId[] {
  return PROVIDER_IDS
}

export function createCostSource(request: SourceRequest): ResolvedCostSource {
  const budget = createApiBudget({
    ceilingUsd: request.budgetCeilingUsd,
    costPerRequestUsd: COST_EXPLORER_REQUEST_USD,
  })

  switch (request.providerId) {
    case 'aws': {
      const provider = new AwsCostProvider({
        budget,
        ...(request.hubRoleArn ? { hubRoleArn: request.hubRoleArn } : {}),
      })
      const source = new AwsCostSource({
        connections: request.connections,
        budget,
        ...(request.hubRoleArn ? { hubRoleArn: request.hubRoleArn } : {}),
      })
      return { source, budget, provider }
    }

    default:
      // Not reachable while PROVIDER_IDS has one entry, but the exhaustive throw
      // is what makes adding a provider a compile error rather than a silent
      // fall-through to a broken dashboard.
      throw new Error(`No adapter is registered for provider "${request.providerId}".`)
  }
}

/** The seeded dataset, which satisfies the same contract a live provider does. */
export function createSeedSource(): CostSource {
  return LibsqlCostStore.open()
}

/**
 * Probe every connection.
 *
 * Runs them concurrently and never rejects: a connections page that crashes
 * because one account is misconfigured is useless for fixing that account.
 */
export async function checkConnections(
  provider: CostProvider,
  connections: readonly Connection[],
): Promise<readonly ConnectionStatus[]> {
  return Promise.all(
    connections.map(async (connection) => ({
      connection,
      health: await provider.checkConnection(connection).catch(
        (error: unknown): ConnectionHealth => ({
          ok: false,
          checkedAt: new Date().toISOString(),
          message: error instanceof Error ? error.message : String(error),
        }),
      ),
    })),
  )
}
