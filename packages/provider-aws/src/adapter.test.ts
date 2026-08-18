import { beforeEach, describe, expect, it } from 'vitest'
import { mockClient } from 'aws-sdk-client-mock'
import {
  CostExplorerClient,
  GetCostAndUsageCommand,
  GetDimensionValuesCommand,
} from '@aws-sdk/client-cost-explorer'
import { createApiBudget, ProviderError, type Connection } from '@finops/core'
import { AwsCostProvider } from './adapter'

/**
 * Every test here runs against a mocked client.
 *
 * Cost Explorer bills $0.01 per paginated request, so a test suite that reached
 * the real API would charge the maintainer for every CI run — and would fail
 * differently depending on whose account it ran in.
 */
const ce = mockClient(CostExplorerClient)

const CONNECTION: Connection = {
  id: 'test',
  providerId: 'aws',
  displayName: 'test account',
}

const RANGE = { start: '2026-07-01', end: '2026-08-01' }

function provider(ceilingUsd = 1) {
  return new AwsCostProvider({
    budget: createApiBudget({ ceilingUsd, costPerRequestUsd: 0.01 }),
  })
}

beforeEach(() => {
  ce.reset()
})

describe('AwsCostProvider.queryCosts', () => {
  it('maps EffectiveCost onto NetAmortizedCost, not AmortizedCost', async () => {
    // The "Net" variants include enterprise discount pricing. Using the non-Net
    // metric overstates what every team costs, which is the whole reason
    // effective cost is the default.
    ce.on(GetCostAndUsageCommand).resolves({
      ResultsByTime: [
        {
          TimePeriod: { Start: '2026-07-01', End: '2026-07-02' },
          Total: { NetAmortizedCost: { Amount: '1234.56', Unit: 'USD' } },
        },
      ],
    })

    const result = await provider().queryCosts(CONNECTION, {
      range: RANGE,
      metric: 'EffectiveCost',
      grain: 'daily',
      groupBy: [],
      filters: [],
    })

    expect(ce.commandCalls(GetCostAndUsageCommand)[0]?.args[0].input.Metrics).toEqual([
      'NetAmortizedCost',
    ])
    expect(result.rows).toEqual([{ period: '2026-07-01', groups: {}, cost: 1234.56 }])
    expect(result.source).toBe('live')
  })

  it('translates FOCUS dimensions to Cost Explorer keys', async () => {
    ce.on(GetCostAndUsageCommand).resolves({ ResultsByTime: [] })

    await provider().queryCosts(CONNECTION, {
      range: RANGE,
      metric: 'BilledCost',
      grain: 'monthly',
      groupBy: ['ServiceName', 'SubAccountId'],
      filters: [],
    })

    const input = ce.commandCalls(GetCostAndUsageCommand)[0]?.args[0].input
    expect(input?.GroupBy).toEqual([
      { Type: 'DIMENSION', Key: 'SERVICE' },
      { Type: 'DIMENSION', Key: 'LINKED_ACCOUNT' },
    ])
    expect(input?.Granularity).toBe('MONTHLY')
  })

  it('sends filters to Cost Explorer instead of dropping them', async () => {
    // They were dropped. The schema validated them, the SQLite store honoured
    // them, and this adapter ignored them — so a filtered question returned an
    // unfiltered answer, in production only, with nothing to indicate it.
    ce.on(GetCostAndUsageCommand).resolves({ ResultsByTime: [] })

    await provider().queryCosts(CONNECTION, {
      range: RANGE,
      metric: 'EffectiveCost',
      grain: 'monthly',
      groupBy: ['PricingUnit'],
      filters: [
        {
          column: 'ServiceName',
          operator: 'in',
          values: ['Amazon Relational Database Service'],
        },
      ],
    })

    expect(ce.commandCalls(GetCostAndUsageCommand)[0]?.args[0].input.Filter).toEqual({
      Dimensions: {
        Key: 'SERVICE',
        Values: ['Amazon Relational Database Service'],
        MatchOptions: ['EQUALS'],
      },
    })
  })

  it('combines several filters and negates `notIn`', async () => {
    ce.on(GetCostAndUsageCommand).resolves({ ResultsByTime: [] })

    await provider().queryCosts(CONNECTION, {
      range: RANGE,
      metric: 'EffectiveCost',
      grain: 'monthly',
      groupBy: [],
      filters: [
        { column: 'ServiceName', operator: 'in', values: ['Amazon EC2'] },
        { column: 'RegionId', operator: 'notIn', values: ['us-east-1'] },
      ],
    })

    expect(ce.commandCalls(GetCostAndUsageCommand)[0]?.args[0].input.Filter).toEqual({
      And: [
        { Dimensions: { Key: 'SERVICE', Values: ['Amazon EC2'], MatchOptions: ['EQUALS'] } },
        {
          Not: {
            Dimensions: { Key: 'REGION', Values: ['us-east-1'], MatchOptions: ['EQUALS'] },
          },
        },
      ],
    })
  })

  it('refuses to filter on a column Cost Explorer cannot express', async () => {
    // Same rule as group-by: an ignored filter still returns a plausible number.
    await expect(
      provider().queryCosts(CONNECTION, {
        range: RANGE,
        metric: 'EffectiveCost',
        grain: 'monthly',
        groupBy: [],
        filters: [{ column: 'ResourceType', operator: 'in', values: ['db.r7g.large'] }],
      }),
    ).rejects.toMatchObject({ kind: 'unsupported' })

    expect(ce.commandCalls(GetCostAndUsageCommand)).toHaveLength(0)
  })

  it('refuses a third group-by instead of silently dropping it', async () => {
    // Cost Explorer accepts at most two. Truncating would return a subtly wrong
    // answer that looks right.
    await expect(
      provider().queryCosts(CONNECTION, {
        range: RANGE,
        metric: 'EffectiveCost',
        grain: 'daily',
        groupBy: ['ServiceName', 'SubAccountId', 'RegionId'],
        filters: [],
      }),
    ).rejects.toMatchObject({ kind: 'unsupported' })

    expect(ce.commandCalls(GetCostAndUsageCommand)).toHaveLength(0)
  })

  it('refuses a metric Cost Explorer cannot report', async () => {
    await expect(
      provider().queryCosts(CONNECTION, {
        range: RANGE,
        metric: 'ContractedCost',
        grain: 'daily',
        groupBy: [],
        filters: [],
      }),
    ).rejects.toBeInstanceOf(ProviderError)
  })

  it('drops zero-cost groups rather than charting empty bars', async () => {
    ce.on(GetCostAndUsageCommand).resolves({
      ResultsByTime: [
        {
          TimePeriod: { Start: '2026-07-01', End: '2026-07-02' },
          Groups: [
            { Keys: ['Amazon EC2'], Metrics: { NetAmortizedCost: { Amount: '100' } } },
            { Keys: ['Amazon SNS'], Metrics: { NetAmortizedCost: { Amount: '0' } } },
          ],
        },
      ],
    })

    const result = await provider().queryCosts(CONNECTION, {
      range: RANGE,
      metric: 'EffectiveCost',
      grain: 'daily',
      groupBy: ['ServiceName'],
      filters: [],
    })

    expect(result.rows).toEqual([
      { period: '2026-07-01', groups: { ServiceName: 'Amazon EC2' }, cost: 100 },
    ])
  })
})

describe('billable request accounting', () => {
  it('charges the budget once per page, not once per query', async () => {
    // Each paginated request is separately billable — the detail that makes an
    // unbounded pagination loop expensive rather than merely slow.
    ce.on(GetCostAndUsageCommand)
      .resolvesOnce({ ResultsByTime: [], NextPageToken: 'a' })
      .resolvesOnce({ ResultsByTime: [], NextPageToken: 'b' })
      .resolves({ ResultsByTime: [] })

    const budget = createApiBudget({ ceilingUsd: 1, costPerRequestUsd: 0.01 })
    const subject = new AwsCostProvider({ budget })

    await subject.queryCosts(CONNECTION, {
      range: RANGE,
      metric: 'EffectiveCost',
      grain: 'daily',
      groupBy: [],
      filters: [],
    })

    expect(budget.requestCount).toBe(3)
    expect(budget.spentUsd).toBeCloseTo(0.03, 4)
  })

  it('stops before spending past the ceiling', async () => {
    ce.on(GetCostAndUsageCommand).resolves({ ResultsByTime: [], NextPageToken: 'more' })

    const budget = createApiBudget({ ceilingUsd: 0.02, costPerRequestUsd: 0.01 })
    const subject = new AwsCostProvider({ budget })

    await expect(
      subject.queryCosts(CONNECTION, {
        range: RANGE,
        metric: 'EffectiveCost',
        grain: 'daily',
        groupBy: [],
        filters: [],
      }),
    ).rejects.toMatchObject({ kind: 'budget_exceeded' })

    expect(budget.spentUsd).toBeLessThanOrEqual(0.02)
  })
})

describe('AwsCostProvider.checkConnection', () => {
  it('reports success without throwing', async () => {
    ce.on(GetDimensionValuesCommand).resolves({ DimensionValues: [{ Value: 'Amazon EC2' }] })

    const health = await provider().checkConnection(CONNECTION)

    expect(health.ok).toBe(true)
  })

  it('returns a diagnosis instead of throwing when access is denied', async () => {
    // A connections page that crashes on one bad account is useless for fixing
    // that account.
    const denied = Object.assign(new Error('not authorized'), { name: 'AccessDeniedException' })
    ce.on(GetDimensionValuesCommand).rejects(denied)

    const health = await provider().checkConnection(CONNECTION)

    expect(health.ok).toBe(false)
    expect(health.missingPermissions).toContain('ce:GetCostAndUsage')
  })

  it('names the ExternalId when a cross-account assumption is denied', async () => {
    const denied = Object.assign(new Error('denied'), { name: 'AccessDeniedException' })
    ce.on(GetDimensionValuesCommand).rejects(denied)

    const health = await provider().checkConnection({
      ...CONNECTION,
      roleArn: 'arn:aws:iam::123456789012:role/FinOpsDashboardReadOnly',
      externalId: 'x'.repeat(16),
    })

    expect(health.ok).toBe(false)
    // An ExternalId mismatch and a missing trust policy both surface as
    // AccessDenied, so the message has to say which to check.
    expect(health.message).toMatch(/ExternalId/i)
  })
})

describe('capabilities', () => {
  it('declares the 14-day resource-level ceiling', async () => {
    // Callers must be able to discover this rather than getting a silently
    // truncated 90-day answer.
    expect(provider().capabilities().resourceLevelDays).toBe(14)
  })

  it('declares the two-dimension group-by ceiling', () => {
    expect(provider().capabilities().maxGroupByColumns).toBe(2)
  })
})
