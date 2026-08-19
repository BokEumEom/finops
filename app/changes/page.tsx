import { explainChange, foldContributions, periodChanges } from '@finops/core'
import { DeltaBars } from '@/components/chart/DeltaBars'
import { DivergingBars } from '@/components/chart/DivergingBars'
import { Card, PageHead } from '@/components/ui/Card'
import { FilterBar } from '@/components/ui/FilterBar'
import { PeriodSelect } from '@/components/ui/PeriodSelect'
import { RangeBar } from '@/components/ui/RangeBar'
import { StatTile } from '@/components/ui/StatTile'
import { buildColorScale } from '@/lib/colors'
import { getPageContext, pivot, rank, type SearchParams } from '@/lib/page-data'
import { getSource } from '@/lib/source'
import { quickPicks } from '@/lib/ranges'

/** Cost data is never baked into the build. See app/anomalies/page.tsx. */
export const dynamic = 'force-dynamic'

/**
 * Tall enough to stand beside the contribution list at the default Top N.
 *
 * Both cards in that row stretch to the taller of the two, so a short chart does
 * not make its own card short — it leaves a void inside it.
 */
const RATE_CHART_HEIGHT = 400

/**
 * Why the total moved.
 *
 * Three views of one question, in the order a review actually asks them: *did*
 * it move (the rate), *what* moved it (the contribution), and *which lines*
 * specifically (the summary). Each is a projection of the same reconciled
 * decomposition, so they cannot disagree with each other.
 */
export default async function ChangesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>
}) {
  const params = await searchParams
  const context = await getPageContext(params)
  const { range, grain, metric, currency, meta, rangeId, t, fmt, topN, months, bounds } = context

  const store = getSource()
  const [totals, byService] = await Promise.all([
    store.queryCosts({ range, metric, grain, groupBy: [], filters: [] }),
    store.queryCosts({ range, metric, grain, groupBy: ['ServiceName'], filters: [] }),
  ])

  const changes = periodChanges(totals.rows.map((r) => ({ period: r.period, cost: r.cost })))
  const comparable = changes.filter((c) => c.change !== undefined || c.absoluteChange !== undefined)

  // The last bucket is partial whenever the range does not end on a period
  // boundary — which is every default view, because billing data ends today.
  //
  // Defaulting the analysis to it headlined "-46.9%" against a month that was
  // eighteen days old. That is not a misleading bar; it is a misleading *page*,
  // because the waterfall and both driver tables inherit the same period.
  const partialFinalPeriod = grain === 'monthly' && !range.end.endsWith('-01')
  const complete = partialFinalPeriod && comparable.length > 1 ? comparable.slice(0, -1) : comparable

  // A bar click still reaches the partial month deliberately; only the default
  // avoids it.
  const requested = typeof params['period'] === 'string' ? params['period'] : undefined
  const focus = comparable.find((c) => c.period === requested) ?? complete[complete.length - 1]

  // Every period that has a predecessor, as the pair it actually compares.
  const comparablePairs = comparable
    .map((c, i) => [comparable[i - 1]?.period ?? c.period, c.period] as const)
    .filter(([previous, current]) => previous !== current)

  const periods = pivot(byService.rows, 'ServiceName')
  const focusIndex = periods.findIndex((p) => p.period === focus?.period)
  const previousPeriod = focusIndex > 0 ? periods[focusIndex - 1] : undefined
  const currentPeriod = focusIndex >= 0 ? periods[focusIndex] : undefined

  const breakdown =
    currentPeriod && previousPeriod
      ? explainChange(
          new Map(Object.entries(previousPeriod.values)),
          new Map(Object.entries(currentPeriod.values)),
          { previousPeriod: previousPeriod.period, currentPeriod: currentPeriod.period },
        )
      : undefined

  const folded = breakdown ? foldContributions(breakdown.contributions, topN) : undefined
  const colorFor = buildColorScale(rank(byService.rows, 'ServiceName').map((s) => s.key))

  return (
    <>
      <PageHead title={t.changes.title} description={t.changes.description} />

      <RangeBar options={quickPicks(meta)} active={rangeId} months={months} bounds={bounds} />

      <FilterBar
        showTopN
        extra={[]}
        trailing={
          <PeriodSelect
            options={comparablePairs}
            {...(focus ? { active: focus.period } : {})}
            grain={grain}
          />
        }
      />

      {breakdown ? (
        <div className="grid grid-4" style={{ marginBottom: 16 }}>
          <StatTile
            label={t.changes.opening}
            value={fmt.currency(breakdown.previousTotal)}
            foot={<span>{fmt.period(breakdown.previousPeriod ?? '', grain)}</span>}
          />
          <StatTile
            label={t.changes.closing}
            value={fmt.currency(breakdown.currentTotal)}
            foot={<span>{fmt.period(breakdown.currentPeriod, grain)}</span>}
          />
          <StatTile
            label={t.changes.colChange}
            value={`${breakdown.absoluteChange >= 0 ? '+' : ''}${fmt.currency(breakdown.absoluteChange)}`}
            {...(breakdown.previousTotal > 0
              ? { delta: breakdown.absoluteChange / breakdown.previousTotal }
              : {})}
          />
          <StatTile
            label={t.changes.increaseFactors}
            value={fmt.count(breakdown.increases.length)}
            foot={
              <span>
                {breakdown.increases[0]?.key ?? '—'}{' '}
                {breakdown.increases[0]
                  ? `+${fmt.currency(breakdown.increases[0].change)}`
                  : ''}
              </span>
            }
          />
        </div>
      ) : null}

      {/* The rate and its attribution, side by side — the reference's two-column
          MoM row. Reading "-12%" and "which services caused it" is one question,
          and stacking them put a scroll between the halves of the answer.

          Equal heights, deliberately. Letting each card hug its content left the
          page background showing beside the taller one, which reads as a broken
          row rather than as two independent cards. The chart is sized to the
          list it sits next to instead. */}
      <div className="grid grid-2" style={{ marginBottom: 16 }}>
        <Card title={t.changes.ratesTitle} subtitle={t.changes.ratesSub}>
          {partialFinalPeriod ? (
            <p style={{ margin: '0 0 10px', fontSize: 12, color: 'var(--ink-muted)' }}>
              {t.changes.partialFinal(fmt.period(comparable[comparable.length - 1]?.period ?? '', grain))}
            </p>
          ) : null}
          <DeltaBars
            data={comparable.map((c) => ({
              period: c.period,
              current: c.current,
              ...(c.change === undefined ? {} : { change: c.change }),
              ...(c.previous === undefined ? {} : { previous: c.previous }),
            }))}
            grain={grain}
            currency={currency}
            height={RATE_CHART_HEIGHT}
            {...(focus ? { selected: focus.period } : {})}
          />
        </Card>

        {breakdown && folded ? (
          <Card
            title={t.changes.contributionTitle}
            subtitle={t.changes.contributionSub(
              fmt.period(breakdown.previousPeriod ?? '', grain),
              fmt.period(breakdown.currentPeriod, grain),
            )}
          >
            <DivergingBars
              currency={currency}
              emptyMessage={t.common.noData}
              items={[
                ...folded.kept.map((c) => ({ key: c.key, label: c.key, value: c.change })),
                // The tail is folded, never dropped: these bars have to sum to
                // the change stated in the tile above them.
                ...(folded.foldedCount > 0
                  ? [
                      {
                        key: '__other__',
                        label: t.changes.otherStep,
                        value: folded.foldedChange,
                      },
                    ]
                  : []),
              ]}
            />
          </Card>
        ) : (
          <div className="empty">
            <p>{t.changes.noPrior}</p>
          </div>
        )}
      </div>

      {breakdown ? (
        <Card title={t.changes.summaryTitle} subtitle={t.changes.summarySub}>
          <div className="grid grid-2" style={{ gap: 20 }}>
            <ChangeTable
              heading={t.changes.increaseFactors}
              rows={breakdown.increases.slice(0, 5)}
              colorFor={colorFor}
              labels={t.changes}
              format={fmt}
            />
            <ChangeTable
              heading={t.changes.decreaseFactors}
              rows={breakdown.decreases.slice(0, 5)}
              colorFor={colorFor}
              labels={t.changes}
              format={fmt}
            />
          </div>
        </Card>
      ) : null}
    </>
  )
}

function ChangeTable({
  heading,
  rows,
  colorFor,
  labels,
  format,
}: {
  heading: string
  rows: readonly { key: string; previous: number; current: number; change: number; shareOfChange: number }[]
  colorFor: (key: string) => string
  labels: { colService: string; colPrevious: string; colCurrent: string; colChange: string; shareOfChange: string }
  format: { currency: (v: number) => string; percent: (v: number, d?: number) => string }
}) {
  return (
    <div>
      <p className="stat-label" style={{ marginBottom: 8 }}>
        {heading}
      </p>
      {rows.length === 0 ? (
        <p style={{ color: 'var(--ink-muted)', fontSize: 13, margin: 0 }}>—</p>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th scope="col">{labels.colService}</th>
                <th scope="col" style={{ textAlign: 'right' }}>
                  {labels.colPrevious}
                </th>
                <th scope="col" style={{ textAlign: 'right' }}>
                  {labels.colCurrent}
                </th>
                <th scope="col" style={{ textAlign: 'right' }}>
                  {labels.colChange}
                </th>
                <th scope="col" style={{ textAlign: 'right' }}>
                  {labels.shareOfChange}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <td className="name">
                    <span className="swatch" style={{ background: colorFor(row.key) }} aria-hidden />
                    {row.key}
                  </td>
                  <td className="num" style={{ color: 'var(--ink-muted)' }}>
                    {format.currency(row.previous)}
                  </td>
                  <td className="num">{format.currency(row.current)}</td>
                  <td
                    className="num"
                    style={{
                      fontWeight: 600,
                      // `--delta-good`, not `--good`: this is a signed amount
                      // read as text, and the two tokens exist to keep that
                      // apart from a fill. `--good` measures 3.27:1 on the light
                      // surface. Identical in dark mode, where both are #0ca30c.
                      color: row.change >= 0 ? 'var(--critical)' : 'var(--delta-good)',
                    }}
                  >
                    {row.change >= 0 ? '+' : ''}
                    {format.currency(row.change)}
                  </td>
                  <td className="num" style={{ color: 'var(--ink-muted)' }}>
                    {format.percent(row.shareOfChange, 0)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
