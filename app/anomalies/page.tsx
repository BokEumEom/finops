import Link from 'next/link'
import { Card, PageHead } from '@/components/ui/Card'
import { StatTile } from '@/components/ui/StatTile'
import { STATUS_COLORS } from '@/lib/colors'
import { createFormatters } from '@/lib/format'
import { getTranslation } from '@/lib/i18n/server'
import { getSource, getSourceMeta } from '@/lib/source'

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
  const [anomalies, meta, { locale, t }] = await Promise.all([
    store.listAnomalies(),
    getSourceMeta(),
    getTranslation(),
  ])
  const fmt = createFormatters(locale, meta.currency)
  const totalImpact = anomalies.reduce((sum, a) => sum + a.impact, 0)

  return (
    <>
      <PageHead
        title={t.anomalies.title}
        description={t.anomalies.description}
      />

      <div className="grid grid-4" style={{ margin: '20px 0 16px' }}>
        <StatTile label={t.anomalies.open} value={fmt.count(anomalies.length)} />
        <StatTile
          label={t.anomalies.estimatedImpact}
          value={fmt.currency(totalImpact)}
          foot={<span>{t.anomalies.estimatedImpactFoot}</span>}
        />
        <StatTile
          label={t.anomalies.largest}
          value={fmt.currency(Math.max(0, ...anomalies.map((a) => a.impact)))}
          foot={<span>{anomalies[0]?.serviceName ?? '—'}</span>}
        />
        <StatTile
          label={t.anomalies.medianLag}
          value={t.anomalies.medianLagValue}
          foot={<span>{t.anomalies.medianLagFoot}</span>}
        />
      </div>

      {anomalies.length === 0 ? (
        <div className="empty">
          <h3>{t.anomalies.emptyTitle}</h3>
          <p>{t.anomalies.emptyBody}</p>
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
                          ? t.anomalies.impactHigh
                          : severity === 'serious'
                            ? t.anomalies.impactMedium
                            : t.anomalies.impactLow}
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
                      {t.anomalies.window(
                        fmt.dayLong(anomaly.startDate),
                        fmt.dayLong(anomaly.endDate),
                        fmt.dayLong(anomaly.detectedOn),
                        fmt.currency(anomaly.baseline),
                      )}
                    </p>
                  </div>

                  <div style={{ textAlign: 'right', flex: 'none' }}>
                    <p className="stat-label" style={{ marginBottom: 3 }}>
                      {t.anomalies.estimatedImpact}
                    </p>
                    <div style={{ fontSize: 24, fontWeight: 640, letterSpacing: '-0.02em' }}>
                      {fmt.currency(anomaly.impact)}
                    </div>
                    <Link
                      href={{
                        pathname: '/explorer',
                        query: { range: '90d', groupBy: 'ServiceName' },
                      }}
                      className="control"
                      style={{ marginTop: 10, display: 'inline-flex' }}
                    >
                      {t.anomalies.investigate}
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
