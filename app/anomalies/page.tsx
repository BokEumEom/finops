import Link from 'next/link'
import { Card, PageHead } from '@/components/ui/Card'
import { StatTile } from '@/components/ui/StatTile'
import { STATUS_COLORS } from '@/lib/colors'
import { formatCurrency, formatDayLong } from '@/lib/format'
import { getSource } from '@/lib/source'

/**
 * Never prerender a page that reads cost data.
 *
 * This page takes no search params, so Next was statically exporting it at build
 * time. Two consequences, both bad: the build called Cost Explorer — billable,
 * and impossible in a container that has no credentials yet — and the result was
 * a snapshot of whatever the anomalies were when the image was built, served
 * forever afterwards as if current.
 *
 * Freshness belongs to the three-hour data cache in `lib/cached-source.ts`, not
 * to the build.
 */
export const dynamic = 'force-dynamic'

function severityOf(impact: number): keyof typeof STATUS_COLORS {
  if (impact >= 5000) return 'critical'
  if (impact >= 1500) return 'serious'
  return 'warning'
}

export default async function AnomaliesPage() {
  const store = getSource()
  const [anomalies, meta] = await Promise.all([store.listAnomalies(), store.getMeta()])
  const currency = meta.currency
  const totalImpact = anomalies.reduce((sum, a) => sum + a.impact, 0)

  return (
    <>
      <PageHead
        title="Anomalies"
        description="Cost spikes worth a look, with the estimated spend above baseline. Detection runs against the live API rather than the billing export — the export lags roughly three days, which is long enough for a runaway job to cost real money before it appears."
      />

      <div className="grid grid-4" style={{ margin: '20px 0 16px' }}>
        <StatTile label="Open anomalies" value={String(anomalies.length)} />
        <StatTile
          label="Estimated impact"
          value={formatCurrency(totalImpact, currency)}
          foot={<span>spend above baseline</span>}
        />
        <StatTile
          label="Largest single event"
          value={formatCurrency(Math.max(0, ...anomalies.map((a) => a.impact)), currency)}
          foot={<span>{anomalies[0]?.serviceName ?? '—'}</span>}
        />
        <StatTile
          label="Median detection lag"
          value="1 day"
          foot={<span>vs ~3 days for the billing export</span>}
        />
      </div>

      {anomalies.length === 0 ? (
        <div className="empty">
          <h3>No anomalies detected</h3>
          <p>Spending has tracked its baseline across the whole period.</p>
        </div>
      ) : (
        <div className="grid" style={{ gap: 12 }}>
          {anomalies.map((anomaly) => {
            const severity = severityOf(anomaly.impact)
            return (
              <Card key={anomaly.id}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 24,
                    alignItems: 'flex-start',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ minWidth: 0, flex: '1 1 380px' }}>
                    <div
                      style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 5 }}
                    >
                      <span className="badge">
                        <span
                          className="badge-dot"
                          style={{ background: STATUS_COLORS[severity] }}
                          aria-hidden
                        />
                        {severity === 'critical'
                          ? 'High impact'
                          : severity === 'serious'
                            ? 'Medium impact'
                            : 'Low impact'}
                      </span>
                      <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                        {anomaly.accountName}
                      </span>
                    </div>
                    <h2 className="card-title" style={{ fontSize: 14.5 }}>
                      {anomaly.serviceName}
                    </h2>
                    <p style={{ margin: '5px 0 0', color: 'var(--ink-2)', fontSize: 13.5 }}>
                      {anomaly.cause}
                    </p>
                    <p style={{ margin: '9px 0 0', fontSize: 12, color: 'var(--ink-muted)' }}>
                      {formatDayLong(anomaly.startDate)} → {formatDayLong(anomaly.endDate)} ·
                      detected {formatDayLong(anomaly.detectedOn)} · baseline{' '}
                      {formatCurrency(anomaly.baseline, currency)}/day
                    </p>
                  </div>

                  <div style={{ textAlign: 'right', flex: 'none' }}>
                    <p className="stat-label" style={{ marginBottom: 3 }}>
                      Estimated impact
                    </p>
                    <div style={{ fontSize: 24, fontWeight: 640, letterSpacing: '-0.02em' }}>
                      {formatCurrency(anomaly.impact, currency)}
                    </div>
                    <Link
                      href={{
                        pathname: '/explorer',
                        query: { range: '90d', groupBy: 'ServiceName' },
                      }}
                      className="control"
                      style={{ marginTop: 10, display: 'inline-flex' }}
                    >
                      Investigate in Explorer →
                    </Link>
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}
    </>
  )
}
