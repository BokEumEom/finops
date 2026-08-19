import { beforeEach, describe, expect, it } from 'vitest'
import { mockClient } from 'aws-sdk-client-mock'
import { CostExplorerClient, GetCostAndUsageCommand } from '@aws-sdk/client-cost-explorer'
import { createApiBudget, ProviderError, type Connection } from '@finops/core'
import { AwsCostSource } from './source'

const ce = mockClient(CostExplorerClient)

const RANGE = { start: '2026-07-01', end: '2026-08-01' }

const QUERY = {
  range: RANGE,
  metric: 'EffectiveCost' as const,
  grain: 'monthly' as const,
  groupBy: [],
  filters: [],
}

function connection(id: string): Connection {
  return { id, providerId: 'aws', displayName: `account ${id}` }
}

function source(connections: readonly Connection[]) {
  return new AwsCostSource({
    connections,
    budget: createApiBudget({ ceilingUsd: 1, costPerRequestUsd: 0.01 }),
  })
}

/** One month of total cost, in whatever currency the caller names. */
function totalIn(unit: string, amount = '1000') {
  return {
    ResultsByTime: [
      {
        TimePeriod: { Start: '2026-07-01', End: '2026-08-01' },
        Total: { NetAmortizedCost: { Amount: amount, Unit: unit } },
      },
    ],
  }
}

beforeEach(() => {
  ce.reset()
})

describe('currency', () => {
  /**
   * The adapter used to hardcode `currency: 'USD'` and never read `Unit` at all.
   *
   * Every screen formats with the currency the source reports, so a KRW account
   * rendered ₩1,000,000 as "$1,000,000" — a number wrong by three orders of
   * magnitude, with no error and nothing on screen to suggest it.
   */
  it('reports the currency Cost Explorer returned rather than assuming USD', async () => {
    ce.on(GetCostAndUsageCommand).resolves(totalIn('KRW'))

    const result = await source([connection('a')]).queryCosts(QUERY)

    expect(result.currency).toBe('KRW')
  })

  it('still reports USD when that is what came back', async () => {
    ce.on(GetCostAndUsageCommand).resolves(totalIn('USD'))

    const result = await source([connection('a')]).queryCosts(QUERY)

    expect(result.currency).toBe('USD')
  })

  /**
   * Merging across connections sums the amounts. That is only meaningful if the
   * amounts share a unit.
   *
   * The merge used to take `results[0].currency` and label the sum with it, so a
   * KRW subsidiary and a USD parent produced one number that was neither, under
   * a symbol belonging to one of them. Refusing is the only honest answer: this
   * tool has no FX rate and should not invent one.
   */
  it('refuses to sum across connections that bill in different currencies', async () => {
    ce.on(GetCostAndUsageCommand)
      .resolvesOnce(totalIn('USD'))
      .resolvesOnce(totalIn('KRW'))

    await expect(source([connection('a'), connection('b')]).queryCosts(QUERY)).rejects.toThrow(
      ProviderError,
    )
  })

  it('names both currencies so the misconfigured account is findable', async () => {
    ce.on(GetCostAndUsageCommand)
      .resolvesOnce(totalIn('USD'))
      .resolvesOnce(totalIn('KRW'))

    await expect(source([connection('a'), connection('b')]).queryCosts(QUERY)).rejects.toThrow(
      /KRW/,
    )
  })

  it('merges normally when every connection agrees', async () => {
    ce.on(GetCostAndUsageCommand).resolves(totalIn('USD', '500'))

    const result = await source([connection('a'), connection('b')]).queryCosts(QUERY)

    expect(result.currency).toBe('USD')
    expect(result.rows.reduce((sum, row) => sum + row.cost, 0)).toBeCloseTo(1000)
  })
})
