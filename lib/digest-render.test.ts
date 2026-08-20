import { describe, expect, it } from 'vitest'
import type { Digest, Finding } from '@finops/core'
import { renderDigestText } from './digest-render'
import { createFormatters } from './format'
import type { Locale } from './i18n/locales'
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
  findings: [],
  quiet: false,
  periodComplete: true,
}

/**
 * The dictionary and the formatters take one locale, not two.
 *
 * Splitting them is how a Korean sentence ends up carrying `Sep 8, 2026` — the
 * words translate and the numbers do not. The route derives both from the same
 * variable; this helper does too, so a test cannot pass on a pairing production
 * never produces.
 */
function render(over: Partial<Digest> = {}, locale: Locale = 'en') {
  const dict = locale === 'ko' ? ko : en
  return renderDigestText(
    { ...base, ...over },
    { t: dict, fmt: createFormatters(locale, 'USD'), metricLabel: dict.metrics.EffectiveCost },
  )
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
      t: en,
      fmt,
      metricLabel: 'Effective cost',
      dashboardUrl: 'https://finops.example.com',
    })

    expect(text).toContain('https://finops.example.com')
  })

  it('renders in Korean when given the Korean dictionary', () => {
    const text = render({}, 'ko')

    expect(text).toContain('다이제스트')
    expect(text).not.toContain('Up\n')
  })
})

const CLIFF: Finding = {
  code: 'cliff',
  weight: 1528,
  basis: 'monthly',
  endDate: '2026-09-08',
  count: 4,
  monthlyAmount: 1528,
}

const MOVED: Finding = {
  code: 'spend-moved',
  weight: 1500,
  basis: 'period',
  change: 1500 / 8500,
  absolute: 1500,
}

describe('renderDigestText — findings', () => {
  /**
   * The reading goes above the evidence, for the same reason it does on the
   * Overview: an interpretation printed after the numbers it interprets is a
   * footnote, and a reader skimming a webhook message on a phone gets the first
   * screen and no more.
   */
  it('puts what stands out above the breakdown it is a reading of', () => {
    const text = render({ findings: [MOVED, CLIFF] })

    expect(text.indexOf(en.digest.stands)).toBeGreaterThan(-1)
    expect(text.indexOf(en.digest.stands)).toBeLessThan(text.indexOf(en.digest.up))
  })

  /**
   * The same sentence the dashboard prints, from the same function. A second
   * switch over `Finding` would typecheck and would drift the first time one of
   * the two was corrected.
   */
  it('renders a finding as the sentence the Overview gives it', () => {
    const text = render({ findings: [CLIFF] })

    expect(text).toContain(en.overview.findingCliff(4, 'Sep 8, 2026', '$1,528'))
  })

  /**
   * The digest names its comparison rather than counting days.
   *
   * "Against the previous 31 days" is what the Overview says because a date
   * picker has no better name for its window. A digest does — and the count
   * would be wrong for a monthly period anyway, since the month before July is
   * 30 days and the month before August is 31.
   */
  it('measures a finding against the comparison period it already names', () => {
    const text = render({ findings: [MOVED] })

    expect(text).toContain(en.overview.findingSpendMoved('+17.6%', '$1,500', '2026-06'))
  })

  it('renders findings in Korean, dates included', () => {
    const text = render({ findings: [CLIFF] }, 'ko')

    expect(text).toContain(ko.digest.stands)
    // The failure this guards is specific: an ISO date inside a Korean sentence
    // on a dashboard where every other date reads 9월 8일.
    expect(text).toContain('9월 8일')
    expect(text).not.toContain('2026-09-08')
  })

  it('says nothing needs attention instead of an empty heading', () => {
    const text = render({ quiet: true, findings: [], increases: [], decreases: [] })

    expect(text).toContain(en.digest.quiet)
    expect(text).not.toContain(en.digest.stands)
  })
})
