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
import { AzureCostProvider, AzureCostSource, AzureManagementClient } from '@finops/provider-azure'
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
  /**
   * Azure client credentials, when the provider is Azure.
   *
   * Deliberately not a `Record<string, string>` of provider-agnostic
   * "credentials". A field that means something different per provider is a
   * field nothing can typecheck, and the switch below is the only place that
   * knows which provider needs what.
   */
  readonly azure?: {
    readonly tenantId: string
    readonly clientId: string
    readonly clientSecret: string
    readonly costColumn?: 'Cost' | 'PreTaxCost'
  }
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
const PROVIDER_IDS: readonly ProviderId[] = ['aws', 'azure']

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

    /**
     * The whole extensibility claim, as a case.
     *
     * Everything a screen needs was already reachable through `CostSource`, so
     * this is the only file that changed to add a second cloud. The budget is
     * created and handed back unused: Cost Management is not metered per query,
     * `costPerQueryUsd` says 0, and the meter reads zero rather than being
     * absent — a page that shows API spend should show "nothing" rather than a
     * gap that reads as "unknown".
     */
    case 'azure': {
      if (!request.azure) {
        throw new Error('Azure needs a tenant, a client id and a client secret, and none were given.')
      }

      const client = new AzureManagementClient({
        tenantId: request.azure.tenantId,
        clientId: request.azure.clientId,
        clientSecret: request.azure.clientSecret,
      })
      const options = {
        client,
        ...(request.azure.costColumn ? { costColumn: request.azure.costColumn } : {}),
      }

      return {
        source: new AzureCostSource({ ...options, connections: request.connections }),
        budget,
        provider: new AzureCostProvider(options),
      }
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
