import type { Connection } from '@finops/core'
import { runProviderConformance } from '@finops/provider-conformance'
import { AzureCostProvider } from './adapter'
import type { AzureCostClient, AzureQueryResponse } from './client'

/**
 * The second adapter, judged by the contract the first one already passes.
 *
 * This is the whole point of the conformance package. Without it, "Azure works"
 * would mean "the tests I wrote for Azure pass", which is a statement about the
 * tests. Here it means Azure answers the same questions, in the same shapes,
 * with the same refusals, as the provider every screen was built against.
 *
 * The client is a stub, and it always will be until somebody points this at a
 * tenant. What is proven is the translation and the contract; what is not is
 * that the request body is one Cost Management accepts.
 */
const CONNECTION: Connection = {
  id: '00000000-0000-0000-0000-000000000000',
  providerId: 'azure',
  displayName: 'conformance fixture',
}

const RANGE = { start: '2026-07-01', end: '2026-08-01' }

/**
 * One row, shaped the way Cost Management shapes them.
 *
 * Positional cells described by a separate `columns` list, a daily date as the
 * *number* `20260701`, and the currency as its own column — three things a
 * fixture copied from Cost Explorer would get wrong, and three things the
 * adapter has to get right before a single figure renders.
 */
export function stubClient(): AzureCostClient {
  return {
    async query(_scope: string, body: unknown): Promise<AzureQueryResponse> {
      const request = body as {
        dataset?: {
          granularity?: string
          grouping?: readonly { name: string }[]
          aggregation?: { totalCost?: { name?: string } }
        }
      }
      const grouping = request.dataset?.grouping ?? []
      const costName = request.dataset?.aggregation?.totalCost?.name ?? 'Cost'
      const monthly = request.dataset?.granularity === 'Monthly'

      return {
        properties: {
          columns: [
            { name: costName, type: 'Number' },
            ...grouping.map((group) => ({ name: group.name, type: 'String' })),
            { name: monthly ? 'BillingMonth' : 'UsageDate', type: monthly ? 'DateTime' : 'Number' },
            { name: 'Currency', type: 'String' },
          ],
          rows: [
            [
              812.4,
              ...grouping.map(() => 'Virtual Machines'),
              monthly ? '2026-07-01T00:00:00' : 20260701,
              'USD',
            ],
          ],
        },
      }
    },
  }
}

runProviderConformance('AzureCostProvider', () => ({
  provider: new AzureCostProvider({ client: stubClient() }),
  connection: CONNECTION,
  range: RANGE,
  groupBy: 'ServiceName',
}))
