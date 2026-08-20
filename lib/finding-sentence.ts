import type { Finding } from '@finops/core'
import type { Formatters } from './format'
import type { Dictionary } from './i18n/dictionaries/en'

/**
 * One code, one sentence, for every surface that prints findings.
 *
 * This lived inside `FindingList` while the Overview was the only reader. The
 * digest now prints the same findings, and a second switch over the same union
 * is the disagreement problem one level down: two renderings of `cliff` that
 * agree on the day they are written and drift the first time one is corrected.
 * The compiler cannot catch that — both would still typecheck.
 *
 * Framework-free on purpose. React would make it unusable from the plain-text
 * renderer, which is where half its readers are.
 *
 * The switch is exhaustive over `Finding['code']`, so a ninth kind fails to
 * compile here until it has something to say — the same guarantee the
 * dictionaries get from `ko` being typed as `en`. Nothing here builds a
 * sentence; it chooses one and hands it the numbers.
 */
export function findingSentence(
  finding: Finding,
  t: Dictionary,
  fmt: Formatters,
  window: string,
): string {
  switch (finding.code) {
    case 'spend-moved':
      // Signed, not absolute. A 12% fall and a 12% rise rendered identically
      // here, on the one line a reader takes as the headline.
      return t.overview.findingSpendMoved(
        fmt.signedPercent(finding.change),
        fmt.currency(Math.abs(finding.absolute)),
        window,
      )
    case 'driver':
      // `shareOfChange` is a contribution and is always absolute; the change
      // itself has a direction, and both drivers are shown at once — one up and
      // one down — so without it the two lines are indistinguishable.
      return t.overview.findingDriver(
        finding.service,
        fmt.percent(Math.abs(finding.shareOfChange)),
        fmt.currency(Math.abs(finding.change)),
        finding.change > 0,
      )
    case 'anomaly':
      return t.overview.findingAnomaly(finding.count, fmt.currency(finding.impact))
    case 'cliff':
      // `dayLong`, as the Commitments screen already formats an expiry. Passing
      // the ISO string through would put `2026-09-08` inside a Korean sentence
      // on a dashboard where every other date reads `9월 8일`.
      return t.overview.findingCliff(
        finding.count,
        fmt.dayLong(finding.endDate),
        fmt.currency(finding.monthlyAmount),
      )
    case 'untagged':
      return t.overview.findingUntagged(fmt.percent(finding.ratio), fmt.currency(finding.amount))
    case 'budget':
      return t.overview.findingBudget(
        finding.name,
        fmt.currency(finding.overBy),
        finding.breached,
        finding.others,
      )
    case 'optimization':
      return t.overview.findingOptimization(
        fmt.currency(finding.amount),
        fmt.currency(finding.quickWinAmount),
      )
    case 'unit-cost':
      // `unit`, not `label`. The metric carries both — "order" and "Orders" —
      // and /unit-economics already says "cost per order" from `unit`, using
      // `label` only to count volume. Reading `label` here rendered "Cost per
      // Orders" and made the two screens name one quantity two ways.
      return t.overview.findingUnitCost(finding.unit, fmt.signedPercent(finding.change), window)
  }
}
