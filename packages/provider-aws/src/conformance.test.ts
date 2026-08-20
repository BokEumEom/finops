import { beforeEach } from 'vitest'
import { mockClient } from 'aws-sdk-client-mock'
import { CostExplorerClient, GetCostAndUsageCommand, GetDimensionValuesCommand } from '@aws-sdk/client-cost-explorer'
import { createApiBudget, type Connection } from '@finops/core'
import { runProviderConformance } from '@finops/provider-conformance'
import { AwsCostProvider } from './adapter'

/**
 * The first adapter, judged by the shared contract rather than by its own tests.
 *
 * Its own suite checks that `EffectiveCost` becomes `NetAmortizedCost` and that
 * the pagination ceiling holds — things only AWS can get wrong. This checks the
 * things *any* adapter can get wrong, and it runs here first so the contract is
 * something a second provider is measured against rather than something written
 * to describe whatever the second provider happened to do.
 */
const ce = mockClient(CostExplorerClient)

const CONNECTION: Connection = {
  id: 'conformance',
  providerId: 'aws',
  displayName: 'conformance fixture',
}

const RANGE = { start: '2026-07-01', end: '2026-08-01' }

beforeEach(() => {
  ce.reset()

  // One bucket, grouped and ungrouped, so the shape checks have rows to look at.
  // Cost Explorer returns `Groups` when a GroupBy was sent and `Total` when it
  // was not, and the adapter has to read both.
  ce.on(GetCostAndUsageCommand).callsFake((input) => ({
    ResultsByTime: [
      {
        TimePeriod: { Start: '2026-07-01', End: '2026-07-02' },
        ...(input.GroupBy
          ? {
              Groups: [
                {
                  Keys: ['Amazon Relational Database Service'],
                  Metrics: { NetAmortizedCost: { Amount: '812.40', Unit: 'USD' } },
                },
              ],
            }
          : { Total: { NetAmortizedCost: { Amount: '812.40', Unit: 'USD' } } }),
      },
    ],
  }))

  ce.on(GetDimensionValuesCommand).resolves({ DimensionValues: [{ Value: 'Amazon EC2' }] })
})

runProviderConformance('AwsCostProvider', () => ({
  provider: new AwsCostProvider({
    budget: createApiBudget({ ceilingUsd: 100, costPerRequestUsd: 0.01 }),
  }),
  connection: CONNECTION,
  range: RANGE,
  groupBy: 'ServiceName',
}))
