import Link from 'next/link'
import type { Finding } from '@finops/core'
import type { Dictionary } from '@/lib/i18n/dictionaries/en'
import type { Formatters } from '@/lib/format'

/**
 * The screen that answers each kind of finding.
 *
 * Routes live here rather than on the `Finding` type: `packages/core` does not
 * know this application has pages, and a finding is a fact about money either
 * way. This is what makes the Overview a hub rather than a dead end.
 */
const HREF: Record<Finding['code'], string> = {
  'spend-moved': '/changes',
  driver: '/changes',
  anomaly: '/anomalies',
  cliff: '/commitments',
  untagged: '/allocation',
  budget: '/budgets',
  optimization: '/optimization',
  'unit-cost': '/unit-economics',
}

/**
 * One code, one sentence, and the compiler holds them together.
 *
 * The switch is exhaustive over `Finding['code']`, so adding a ninth kind fails
 * to compile here until it has something to say — the same guarantee the
 * dictionaries get from `ko` being typed as `en`. Nothing in this function
 * builds a sentence; it chooses one and hands it the numbers.
 */
function sentence(finding: Finding, t: Dictionary, fmt: Formatters, window: string): string {
  switch (finding.code) {
    case 'spend-moved':
      // Signed, not absolute. A 12% fall and a 12% rise rendered identically
      // here, on the one line a reader takes as the headline of the page.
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
      return t.overview.findingBudget(finding.name, fmt.currency(finding.overBy), finding.breached)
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

export function FindingList({
  findings,
  t,
  fmt,
  window,
}: {
  findings: readonly Finding[]
  t: Dictionary
  fmt: Formatters
  window: string
}) {
  // An empty card reads as broken; a quiet one reads as a claim. They are
  // different statements and only one of them is true here.
  if (findings.length === 0) {
    return (
      <div>
        <p style={{ margin: 0, fontSize: 14 }}>{t.overview.findingsQuiet}</p>
        <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--ink-muted)' }}>
          {t.overview.findingsQuietFoot}
        </p>
      </div>
    )
  }

  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10 }}>
      {findings.map((finding, index) => (
        <li key={`${finding.code}-${index}`} style={{ display: 'flex', gap: 12, fontSize: 14 }}>
          <span style={{ flex: 1, wordBreak: 'keep-all' }}>{sentence(finding, t, fmt, window)}</span>
          <Link href={HREF[finding.code]} style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
            {t.common.viewDetail}
          </Link>
        </li>
      ))}
    </ul>
  )
}
