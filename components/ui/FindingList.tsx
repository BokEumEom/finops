import Link from 'next/link'
import type { Finding } from '@finops/core'
import { findingSentence } from '@/lib/finding-sentence'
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
          <span style={{ flex: 1, wordBreak: 'keep-all' }}>
            {findingSentence(finding, t, fmt, window)}
          </span>
          <Link href={HREF[finding.code]} style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
            {t.common.viewDetail}
          </Link>
        </li>
      ))}
    </ul>
  )
}
