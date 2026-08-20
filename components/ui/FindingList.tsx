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
      return t.overview.findingSpendMoved(
        fmt.percent(Math.abs(finding.change)),
        fmt.currency(Math.abs(finding.absolute)),
        window,
      )
    case 'driver':
      return t.overview.findingDriver(
        finding.service,
        fmt.percent(Math.abs(finding.shareOfChange)),
        fmt.currency(Math.abs(finding.change)),
      )
    case 'anomaly':
      return t.overview.findingAnomaly(finding.count, fmt.currency(finding.impact))
    case 'cliff':
      return t.overview.findingCliff(
        finding.count,
        finding.endDate,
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
      return t.overview.findingUnitCost(finding.label, fmt.percent(finding.change), window)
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
