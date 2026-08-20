import { describe, expect, it } from 'vitest'
import { ProviderError, type Connection } from '@finops/core'
import { AzureCostProvider } from './adapter'
import type { AzureCostClient, AzureQueryResponse } from './client'

/**
 * The things only Azure can get wrong.
 *
 * Everything a provider can get wrong lives in `conformance.test.ts`, which runs
 * the shared contract. This file is the other half: the translation decisions
 * that are specific to Cost Management and that would each produce a plausible
 * wrong number rather than an error.
 */
const CONNECTION: Connection = {
  id: '00000000-0000-0000-0000-000000000000',
  providerId: 'azure',
  displayName: 'test scope',
}

const RANGE = { start: '2026-07-01', end: '2026-08-01' }

interface Call {
  readonly scope: string
  readonly body: Record<string, unknown>
}

function recorder(responses: AzureQueryResponse[] = [{ properties: { columns: [], rows: [] } }]) {
  const calls: Call[] = []
  let index = 0

  const client: AzureCostClient = {
    async query(scope, body) {
      calls.push({ scope, body: body as Record<string, unknown> })
      const response = responses[Math.min(index, responses.length - 1)]
      index += 1
      return response ?? { properties: { columns: [], rows: [] } }
    },
  }

  return { client, calls }
}

function dataset(call: Call | undefined): Record<string, unknown> {
  return (call?.body['dataset'] ?? {}) as Record<string, unknown>
}

describe('AzureCostProvider.queryCosts', () => {
  /**
   * The structural difference from Cost Explorer, and the one most likely to be
   * copied wrong. AWS chooses amortized-versus-billed by naming a metric; Azure
   * chooses it by naming the dataset and sums the same cost column either way.
   * Getting it backwards returns a plausible number from the wrong ledger.
   */
  it('selects amortized cost by dataset type, not by metric name', async () => {
    const { client, calls } = recorder()

    await new AzureCostProvider({ client }).queryCosts(CONNECTION, {
      range: RANGE,
      metric: 'EffectiveCost',
      grain: 'daily',
      groupBy: [],
      filters: [],
    })

    expect(calls[0]?.body['type']).toBe('AmortizedCost')
  })

  it('asks for actual cost when billed cost was requested', async () => {
    const { client, calls } = recorder()

    await new AzureCostProvider({ client }).queryCosts(CONNECTION, {
      range: RANGE,
      metric: 'BilledCost',
      grain: 'daily',
      groupBy: [],
      filters: [],
    })

    expect(calls[0]?.body['type']).toBe('ActualCost')
  })

  /**
   * Every range in this codebase is half-open and Cost Management's `to` is
   * inclusive. Passing `end` straight through adds a day to every window on
   * every screen — and the extra day is real data, so nothing looks wrong.
   */
  it('converts the exclusive end of a range to the inclusive one Azure expects', async () => {
    const { client, calls } = recorder()

    await new AzureCostProvider({ client }).queryCosts(CONNECTION, {
      range: RANGE,
      metric: 'BilledCost',
      grain: 'daily',
      groupBy: [],
      filters: [],
    })

    expect(calls[0]?.body['timePeriod']).toEqual({ from: '2026-07-01', to: '2026-07-31' })
  })

  it('reads a daily bucket from the number Azure sends instead of a date', async () => {
    const { client } = recorder([
      {
        properties: {
          columns: [{ name: 'Cost' }, { name: 'UsageDate' }, { name: 'Currency' }],
          rows: [[812.4, 20260701, 'USD']],
        },
      },
    ])

    const result = await new AzureCostProvider({ client }).queryCosts(CONNECTION, {
      range: RANGE,
      metric: 'BilledCost',
      grain: 'daily',
      groupBy: [],
      filters: [],
    })

    expect(result.rows).toEqual([{ period: '2026-07-01', groups: {}, cost: 812.4 }])
    expect(result.currency).toBe('USD')
  })

  it('reads a monthly bucket from the ISO timestamp under a different column name', async () => {
    const { client } = recorder([
      {
        properties: {
          columns: [{ name: 'Cost' }, { name: 'BillingMonth' }, { name: 'Currency' }],
          rows: [[812.4, '2026-07-01T00:00:00', 'USD']],
        },
      },
    ])

    const result = await new AzureCostProvider({ client }).queryCosts(CONNECTION, {
      range: RANGE,
      metric: 'BilledCost',
      grain: 'monthly',
      groupBy: [],
      filters: [],
    })

    expect(result.rows[0]?.period).toBe('2026-07')
  })

  /**
   * The column order is a property of the response, not of the request, and a
   * continuation page is a fresh response. Indexing once and reusing it would
   * work until the day it did not — and would then read every cost out of the
   * currency column, silently.
   */
  it('re-indexes the columns on every page rather than trusting the first', async () => {
    const { client } = recorder([
      {
        properties: {
          columns: [{ name: 'Cost' }, { name: 'UsageDate' }, { name: 'Currency' }],
          rows: [[100, 20260701, 'USD']],
          nextLink: 'https://management.azure.com/next',
        },
      },
      {
        // Same data, columns in a different order.
        properties: {
          columns: [{ name: 'UsageDate' }, { name: 'Currency' }, { name: 'Cost' }],
          rows: [[20260702, 'USD', 250]],
        },
      },
    ])

    const result = await new AzureCostProvider({ client }).queryCosts(CONNECTION, {
      range: RANGE,
      metric: 'BilledCost',
      grain: 'daily',
      groupBy: [],
      filters: [],
    })

    expect(result.rows).toEqual([
      { period: '2026-07-01', groups: {}, cost: 100 },
      { period: '2026-07-02', groups: {}, cost: 250 },
    ])
  })

  it('follows nextLink rather than repeating the first page', async () => {
    const { client, calls } = recorder([
      {
        properties: {
          columns: [{ name: 'Cost' }, { name: 'UsageDate' }],
          rows: [[100, 20260701]],
          nextLink: 'https://management.azure.com/next',
        },
      },
      { properties: { columns: [{ name: 'Cost' }, { name: 'UsageDate' }], rows: [[1, 20260702]] } },
    ])

    await new AzureCostProvider({ client }).queryCosts(CONNECTION, {
      range: RANGE,
      metric: 'BilledCost',
      grain: 'daily',
      groupBy: [],
      filters: [],
    })

    expect(calls).toHaveLength(2)
  })

  it('refuses a list price it has no source for, rather than answering with actual cost', async () => {
    const { client } = recorder()

    // Returning actual cost here would render the effective savings rate as 0%
    // on every screen that shows one — a figure, not an error.
    await expect(
      new AzureCostProvider({ client }).queryCosts(CONNECTION, {
        range: RANGE,
        metric: 'ListCost',
        grain: 'daily',
        groupBy: [],
        filters: [],
      }),
    ).rejects.toBeInstanceOf(ProviderError)
  })

  it('refuses an exclusion filter instead of enumerating everything else', async () => {
    const { client } = recorder()

    await expect(
      new AzureCostProvider({ client }).queryCosts(CONNECTION, {
        range: RANGE,
        metric: 'BilledCost',
        grain: 'daily',
        groupBy: [],
        filters: [{ column: 'ServiceName', operator: 'notIn', values: ['Storage'] }],
      }),
    ).rejects.toBeInstanceOf(ProviderError)
  })

  it('expands a bare subscription id into a scope, and passes a scope path through', async () => {
    const bare = recorder()
    await new AzureCostProvider({ client: bare.client }).queryCosts(CONNECTION, {
      range: RANGE,
      metric: 'BilledCost',
      grain: 'daily',
      groupBy: [],
      filters: [],
    })
    expect(bare.calls[0]?.scope).toBe('/subscriptions/00000000-0000-0000-0000-000000000000')

    const path = recorder()
    await new AzureCostProvider({ client: path.client }).queryCosts(
      { ...CONNECTION, id: '/providers/Microsoft.Billing/billingAccounts/70664866' },
      { range: RANGE, metric: 'BilledCost', grain: 'daily', groupBy: [], filters: [] },
    )
    expect(path.calls[0]?.scope).toBe('/providers/Microsoft.Billing/billingAccounts/70664866')
  })

  it('sums the column the scope actually names', async () => {
    // Enterprise Agreement scopes report `PreTaxCost` and Microsoft Customer
    // Agreement ones report `Cost`. Asking for the wrong one is an error from
    // Azure rather than a wrong number — but only after somebody deployed it.
    const { client, calls } = recorder()

    await new AzureCostProvider({ client, costColumn: 'PreTaxCost' }).queryCosts(CONNECTION, {
      range: RANGE,
      metric: 'BilledCost',
      grain: 'daily',
      groupBy: [],
      filters: [],
    })

    const aggregation = dataset(calls[0])['aggregation'] as { totalCost: { name: string } }
    expect(aggregation.totalCost.name).toBe('PreTaxCost')
  })
})

describe('AzureCostProvider.queryCostsByTag', () => {
  it('groups by TagKey, which is a different grouping type from a dimension', async () => {
    const { client, calls } = recorder()

    await new AzureCostProvider({ client }).queryCostsByTag(CONNECTION, RANGE, 'EffectiveCost', 'team')

    // Asking for a tag as a dimension is an error from Cost Management, not an
    // empty result — so this is the difference between a working screen and a
    // 400 the first time somebody opens Allocation.
    expect(dataset(calls[0])['grouping']).toEqual([{ type: 'TagKey', name: 'team' }])
  })

  it('reads an empty tag value as untagged rather than as a team with no name', async () => {
    const { client } = recorder([
      {
        properties: {
          columns: [{ name: 'Cost' }, { name: 'team' }, { name: 'UsageDate' }],
          rows: [
            [100, 'platform', 20260701],
            [40, '', 20260701],
          ],
        },
      },
    ])

    const rows = await new AzureCostProvider({ client }).queryCostsByTag(
      CONNECTION,
      RANGE,
      'EffectiveCost',
      'team',
    )

    // `2026-07`, not `2026-07-01`: this call defaults to monthly grain, and the
    // bucket follows the grain that was asked for rather than the shape of the
    // date column that came back.
    expect(rows).toEqual([
      { period: '2026-07', groupValue: 'platform', cost: 100 },
      { period: '2026-07', groupValue: null, cost: 40 },
    ])
  })
})

describe('AzureCostProvider.checkConnection', () => {
  it('reports a refusal as an answer, naming the permission it needs', async () => {
    const client: AzureCostClient = {
      async query() {
        throw new ProviderError('forbidden', 'not authorized')
      },
    }

    const health = await new AzureCostProvider({ client }).checkConnection(CONNECTION)

    expect(health.ok).toBe(false)
    expect(health.missingPermissions).toEqual(['Microsoft.CostManagement/query/action'])
  })
})
