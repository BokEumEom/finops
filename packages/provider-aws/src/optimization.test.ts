import { beforeEach, describe, expect, it } from 'vitest'
import { mockClient } from 'aws-sdk-client-mock'
import {
  CostOptimizationHubClient,
  ListEnrollmentStatusesCommand,
  ListRecommendationsCommand,
} from '@aws-sdk/client-cost-optimization-hub'
import { listOptimizations } from './optimization'

const hub = mockClient(CostOptimizationHubClient)

function enrolled() {
  hub.on(ListEnrollmentStatusesCommand).resolves({ items: [{ accountId: '1', status: 'Active' }] })
}

const RAW = {
  recommendationId: 'r1',
  accountId: '111122223333',
  region: 'ap-northeast-2',
  resourceId: 'vol-abc',
  currentResourceType: 'EbsVolume',
  actionType: 'Delete',
  estimatedMonthlySavings: 42.5,
  estimatedMonthlyCost: 42.5,
  estimatedSavingsPercentage: 100,
  implementationEffort: 'VeryLow',
  restartNeeded: false,
  rollbackPossible: true,
  currencyCode: 'USD',
  recommendationLookbackPeriodInDays: 14,
}

beforeEach(() => {
  hub.reset()
})

describe('listOptimizations', () => {
  it('maps a recommendation onto the provider-neutral shape', async () => {
    enrolled()
    hub.on(ListRecommendationsCommand).resolves({ items: [RAW] })

    const report = await listOptimizations()

    expect(report.optimizations[0]).toMatchObject({
      id: 'r1',
      action: 'Delete',
      resourceId: 'vol-abc',
      monthlySavings: 42.5,
      effort: 'VeryLow',
      lookbackDays: 14,
    })
  })

  it('converts the savings percentage to a ratio', async () => {
    enrolled()
    hub.on(ListRecommendationsCommand).resolves({
      items: [{ ...RAW, estimatedSavingsPercentage: 65 }],
    })

    expect((await listOptimizations()).optimizations[0]?.savingsRate).toBeCloseTo(0.65)
  })

  /**
   * The Hub returns commitment purchases from the same call. They already have
   * a screen, fed by Cost Explorer, and a reader who adds one screen's total to
   * the other's would be counting the same dollars twice.
   */
  it('drops commitment purchases, which the commitments screen already reports', async () => {
    enrolled()
    hub.on(ListRecommendationsCommand).resolves({
      items: [
        { ...RAW, recommendationId: 'sp', actionType: 'PurchaseSavingsPlans' },
        { ...RAW, recommendationId: 'ri', actionType: 'PurchaseReservedInstances' },
        { ...RAW, recommendationId: 'keep', actionType: 'Rightsize' },
      ],
    })

    expect((await listOptimizations()).optimizations.map((o) => o.id)).toEqual(['keep'])
  })

  it('drops a recommendation that saves nothing', async () => {
    enrolled()
    hub.on(ListRecommendationsCommand).resolves({
      items: [{ ...RAW, recommendationId: 'zero', estimatedMonthlySavings: 0 }],
    })

    expect((await listOptimizations()).optimizations).toHaveLength(0)
  })

  it('ranks by savings', async () => {
    enrolled()
    hub.on(ListRecommendationsCommand).resolves({
      items: [
        { ...RAW, recommendationId: 'small', estimatedMonthlySavings: 5 },
        { ...RAW, recommendationId: 'large', estimatedMonthlySavings: 500 },
      ],
    })

    expect((await listOptimizations()).optimizations.map((o) => o.id)).toEqual(['large', 'small'])
  })

  /**
   * An unenrolled account returns an empty list, which reads as a clean estate.
   * That is the more expensive of the two misreadings, so it is named.
   */
  it('says the Hub is not enabled rather than reporting no waste', async () => {
    hub.on(ListEnrollmentStatusesCommand).resolves({ items: [{ status: 'Inactive' }] })

    const report = await listOptimizations()

    expect(report.unavailable).toMatch(/not enabled/i)
    expect(report.optimizations).toHaveLength(0)
  })

  it('treats a missing enrollment list as not enabled', async () => {
    hub.on(ListEnrollmentStatusesCommand).resolves({})

    expect((await listOptimizations()).unavailable).toMatch(/not enabled/i)
  })

  it('does not call for recommendations when enrollment is inactive', async () => {
    hub.on(ListEnrollmentStatusesCommand).resolves({ items: [{ status: 'Inactive' }] })

    await listOptimizations()

    expect(hub.commandCalls(ListRecommendationsCommand)).toHaveLength(0)
  })

  it('reports a missing permission as configuration rather than failing the page', async () => {
    hub.on(ListEnrollmentStatusesCommand).rejects(
      Object.assign(new Error('nope'), { name: 'AccessDeniedException' }),
    )

    const report = await listOptimizations()

    expect(report.unavailable).toMatch(/cost-optimization-hub:/)
  })

  it('follows pagination', async () => {
    enrolled()
    hub
      .on(ListRecommendationsCommand)
      .resolvesOnce({ items: [{ ...RAW, recommendationId: 'p1' }], nextToken: 't' })
      .resolvesOnce({ items: [{ ...RAW, recommendationId: 'p2' }] })

    expect((await listOptimizations()).optimizations).toHaveLength(2)
  })

  /**
   * Unknown effort is treated as the most expensive, not the least: a value this
   * adapter does not recognise must not be able to promote something into the
   * quick-wins list, which is the one list people act on without checking.
   */
  it('treats an unrecognised effort as the highest', async () => {
    enrolled()
    hub.on(ListRecommendationsCommand).resolves({
      items: [{ ...RAW, implementationEffort: 'Wildly Unexpected' }],
    })

    expect((await listOptimizations()).optimizations[0]?.effort).toBe('VeryHigh')
  })

  it('treats an unstated rollback as not rollbackable', async () => {
    enrolled()
    hub.on(ListRecommendationsCommand).resolves({
      items: [{ ...RAW, rollbackPossible: undefined }],
    })

    expect((await listOptimizations()).optimizations[0]?.rollbackPossible).toBe(false)
  })

  it('carries the currency the provider reported', async () => {
    enrolled()
    hub.on(ListRecommendationsCommand).resolves({ items: [{ ...RAW, currencyCode: 'KRW' }] })

    expect((await listOptimizations()).currency).toBe('KRW')
  })
})
