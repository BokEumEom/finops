import { describe, expect, it } from 'vitest'
import type { Digest } from '@finops/core'
import { renderDigestText } from './digest-render'
import { createFormatters } from './format'
import { en } from './i18n/dictionaries/en'
import { ko } from './i18n/dictionaries/ko'

const fmt = createFormatters('en', 'USD')

const base: Digest = {
  period: { start: '2026-07-01', end: '2026-08-01', label: '2026-07' },
  comparison: { start: '2026-06-01', end: '2026-07-01', label: '2026-06' },
  currency: 'USD',
  total: 10_000,
  previousTotal: 8500,
  absoluteChange: 1500,
  change: 1500 / 8500,
  increases: [
    { key: 'Amazon RDS', current: 6000, previous: 4000, change: 2000, shareOfChange: 0.8 },
  ],
  decreases: [
    { key: 'Amazon EC2', current: 3000, previous: 3500, change: -500, shareOfChange: 0.2 },
  ],
  anomalies: [],
  budgets: [],
  quiet: false,
  periodComplete: true,
}

function render(over: Partial<Digest> = {}, dict = en) {
  return renderDigestText({ ...base, ...over }, { t: dict.digest, fmt, metricLabel: 'Effective cost' })
}

describe('renderDigestText', () => {
  it('leads with the period and the total', () => {
    const text = render()

    expect(text).toContain('2026-07')
    expect(text).toContain('$10,000')
  })

  it('states the change against the named comparison period', () => {
    const text = render()

    expect(text).toContain('+17.6%')
    expect(text).toContain('2026-06')
  })

  it('lists the movers with amounts and their share of the movement', () => {
    const text = render()

    expect(text).toContain('Amazon RDS')
    expect(text).toContain('$2,000')
    expect(text).toContain('80%')
  })

  it('says so rather than showing an empty comparison', () => {
    const text = render({ change: undefined, previousTotal: undefined, comparison: undefined })

    expect(text).toContain(en.digest.noComparison)
  })

  /**
   * The unit line goes above the movers on purpose.
   *
   * "Spend rose 17.6%" invites "we grew"; "cost per order rose 4.8%" does not.
   * Whichever is read first frames everything under it.
   */
  it('puts cost per unit before the breakdown when there is one', () => {
    const text = render({
      unitCost: { label: 'Orders', unit: 'order', current: 0.44, previous: 0.42, change: 0.0476 },
    })

    expect(text.indexOf('order')).toBeLessThan(text.indexOf('Amazon RDS'))
  })

  it('keeps sub-cent precision on the unit cost', () => {
    const text = render({
      unitCost: { label: 'Orders', unit: 'order', current: 0.0108, previous: 0.0102 },
    })

    expect(text).toContain('$0.0108')
    expect(text).not.toContain('$0.01 ')
  })

  it('lists anomalies with what caused them', () => {
    const text = render({
      anomalies: [
        {
          id: 'a1',
          detectedOn: '2026-07-14',
          accountName: 'acme-prod',
          serviceName: 'Amazon RDS',
          impact: 1200,
          cause: 'Unpartitioned table scan',
        },
      ],
    })

    expect(text).toContain('Unpartitioned table scan')
    expect(text).toContain('$1,200')
  })

  it('distinguishes a breached budget from one only forecast to breach', () => {
    const text = render({
      budgets: [
        { id: 'b1', name: 'Platform', monthlyLimit: 10_000, actual: 12_000, forecast: 12_000, breached: true },
        { id: 'b2', name: 'Data', monthlyLimit: 10_000, actual: 6000, forecast: 11_000, breached: false },
      ],
    })

    expect(text).toContain(en.digest.budgetOver)
    expect(text).toContain(en.digest.budgetForecast)
  })

  /**
   * Saying "nothing happened" is what buys the credibility to be believed on the
   * week something does. A digest that always reads as an alert gets filtered.
   */
  it('says nothing needs attention rather than padding a flat period', () => {
    const text = render({ quiet: true, increases: [], decreases: [], change: 0.001 })

    expect(text).toContain(en.digest.quiet)
    expect(text).not.toContain(en.digest.up)
  })

  /**
   * The failure the change page shipped once: a range ending today headlined a
   * 46.9% collapse against a month that was eighteen days old.
   */
  it('warns first when the period has not finished', () => {
    const text = render({ periodComplete: false })
    const warning = text.indexOf('has not finished')

    expect(warning).toBeGreaterThan(-1)
    expect(warning).toBeLessThan(text.indexOf('$10,000'))
  })

  it('appends the dashboard link when one is configured', () => {
    const text = renderDigestText(base, {
      t: en.digest,
      fmt,
      metricLabel: 'Effective cost',
      dashboardUrl: 'https://finops.example.com',
    })

    expect(text).toContain('https://finops.example.com')
  })

  it('renders in Korean when given the Korean dictionary', () => {
    const text = render({}, ko)

    expect(text).toContain('다이제스트')
    expect(text).not.toContain('Up\n')
  })
})
