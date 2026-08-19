import { quickWins, summarizeOptimizations } from '@finops/core'
import { BarList } from '@/components/chart/BarList'
import { Card, PageHead } from '@/components/ui/Card'
import { StatTile } from '@/components/ui/StatTile'
import { buildColorScale } from '@/lib/colors'
import { getPageContext, type SearchParams } from '@/lib/page-data'
import { getSource } from '@/lib/source'

/** Cost data is never baked into the build. See app/anomalies/page.tsx. */
export const dynamic = 'force-dynamic'

/**
 * The other half of optimization.
 *
 * Commitments (M4) lower the rate on what you run. This is what you should stop
 * running, and in most estates it holds more recoverable spend than any
 * commitment does — it was scoped into M4, never built, and reported as done for
 * a day until `fc57923` corrected that.
 *
 * No range filter, deliberately: a recommendation is about the estate as it is
 * now. Reading it against last quarter would answer a question nobody asked.
 */
export default async function OptimizationPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>
}) {
  // A recommendation is about the estate as it is now, so this query takes no
  // arguments and has no reason to wait for the page context.
  const [context, report] = await Promise.all([
    getPageContext(await searchParams),
    getSource().optimizations(),
  ])
  const { t, fmt } = context
  const summary = summarizeOptimizations(report.optimizations)
  const wins = quickWins(report.optimizations)
  const winTotal = wins.reduce((sum, w) => sum + w.monthlySavings, 0)
  const largest = report.optimizations[0]

  const colorFor = buildColorScale(summary.byAction.map((a) => a.action))

  return (
    <>
      <PageHead title={t.optimization.title} description={t.optimization.description} />

      {report.unavailable ? (
        <Card title={t.optimization.unavailableTitle}>
          <p className="muted">{report.unavailable}</p>
        </Card>
      ) : report.optimizations.length === 0 ? (
        <Card title={t.optimization.unavailableTitle}>
          <p className="muted">{t.optimization.empty}</p>
        </Card>
      ) : (
        <>
          <div className="grid grid-4" style={{ marginBottom: 16 }}>
            <StatTile
              label={t.optimization.identified}
              value={fmt.currency(summary.totalMonthlySavings)}
              foot={
                <span>{t.optimization.identifiedFoot(fmt.count(summary.resourceCount))}</span>
              }
            />
            <StatTile
              label={t.optimization.quickWinValue}
              value={fmt.currency(winTotal)}
              foot={<span>{t.optimization.quickWinFoot}</span>}
            />
            <StatTile
              label={t.optimization.largest}
              value={largest ? fmt.currency(largest.monthlySavings) : '—'}
              foot={
                <span>{largest ? t.optimization.largestFoot(largest.resourceType) : '—'}</span>
              }
            />
            <StatTile
              label={t.optimization.affected}
              value={fmt.count(summary.resourceCount)}
              foot={<span>{t.optimization.affectedFoot}</span>}
            />
          </div>

          {/* Named on the screen, not only in a plan document. Adding this page's
              total to the Commitments page's would double-count. */}
          <div className="notice" style={{ marginBottom: 16, borderLeftColor: 'var(--warning)' }}>
            <span aria-hidden style={{ lineHeight: 1.4 }}>
              ◆
            </span>
            <p style={{ margin: 0 }}>
              <strong>{t.optimization.caveatTitle}</strong> {t.optimization.caveatBody}
            </p>
          </div>

          <div className="grid grid-2">
            <Card title={t.optimization.quickWinsTitle} subtitle={t.optimization.quickWinsSub}>
              {wins.length === 0 ? (
                <p className="muted">{t.optimization.empty}</p>
              ) : (
                <div className="table-wrap">
                  <table className="data">
                    <thead>
                      <tr>
                        <th scope="col">{t.optimization.colResource}</th>
                        <th scope="col">{t.optimization.colAction}</th>
                        <th scope="col" style={{ textAlign: 'right' }}>
                          {t.optimization.colSaving}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {wins.map((win) => (
                        <tr key={win.id}>
                          <td className="name">{win.resourceType}</td>
                          <td>
                            {t.optimization.action[win.action]}
                            {win.restartNeeded ? (
                              <span className="pill" style={{ marginLeft: 8 }}>
                                {t.optimization.restart}
                              </span>
                            ) : null}
                          </td>
                          <td className="num">{fmt.currency(win.monthlySavings)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card title={t.optimization.byActionTitle} subtitle={t.optimization.byActionSub}>
              <BarList
                currency={context.currency}
                showShare={false}
                items={summary.byAction.map((entry) => ({
                  key: entry.action,
                  label: t.optimization.action[entry.action],
                  value: entry.monthlySavings,
                  color: colorFor(entry.action),
                  note: fmt.count(entry.count),
                }))}
                emptyMessage={t.optimization.empty}
              />
            </Card>
          </div>

          <Card title={t.optimization.tableTitle}>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th scope="col">{t.optimization.colResource}</th>
                    <th scope="col">{t.optimization.colAction}</th>
                    <th scope="col">{t.optimization.colCurrent}</th>
                    <th scope="col">{t.optimization.colRecommended}</th>
                    <th scope="col">{t.optimization.colEffort}</th>
                    <th scope="col" style={{ textAlign: 'right' }}>
                      {t.optimization.colSaving}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {report.optimizations.map((item) => (
                    <tr key={item.id}>
                      <td className="name">{item.resourceId.split('/').pop() ?? item.resourceId}</td>
                      <td>{t.optimization.action[item.action]}</td>
                      <td className="muted">{item.currentSummary ?? '—'}</td>
                      <td className="muted">{item.recommendedSummary ?? '—'}</td>
                      <td>
                        {t.optimization.effort[item.effort]}
                        {item.rollbackPossible ? null : (
                          <span className="pill" style={{ marginLeft: 8 }}>
                            {t.optimization.oneWay}
                          </span>
                        )}
                      </td>
                      <td className="num" style={{ fontWeight: 600 }}>
                        {fmt.currency(item.monthlySavings)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </>
  )
}
