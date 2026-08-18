import { isDimensionColumn, type DimensionColumn } from '@finops/focus'
import { Legend } from '@/components/chart/Legend'
import { StackedColumns } from '@/components/chart/StackedColumns'
import { TableView } from '@/components/chart/TableView'
import { Card, PageHead } from '@/components/ui/Card'
import { FilterBar } from '@/components/ui/FilterBar'
import { QuickPicks } from '@/components/ui/QuickPicks'
import { buildColorScale, orderSeries } from '@/lib/colors'
import { getPageContext, pivot, rank, type SearchParams } from '@/lib/page-data'
import { getSource } from '@/lib/source'
import { quickPicks } from '@/lib/ranges'

/** The dimensions worth pivoting on. A full FOCUS column list would be noise. */
const GROUP_OPTIONS: readonly DimensionColumn[] = [
  'ServiceName',
  'ServiceCategory',
  'SubAccountName',
  'RegionName',
  'ChargeCategory',
  'ResourceType',
  'CommitmentDiscountStatus',
  'PricingUnit',
]

/** Cost data is never baked into the build. See app/anomalies/page.tsx. */
export const dynamic = 'force-dynamic'

export default async function ExplorerPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>
}) {
  const params = await searchParams
  const context = await getPageContext(params)
  const { range, grain, metric, currency, meta, rangeId, t, fmt, topN } = context
  const metricLabel = t.metrics[metric]
  const groupLabel = (column: DimensionColumn) => t.columns[column]

  const requested = typeof params['groupBy'] === 'string' ? params['groupBy'] : undefined
  const groupBy: DimensionColumn =
    requested && isDimensionColumn(requested) ? requested : 'ServiceName'

  const store = getSource()
  const [result, total] = await Promise.all([
    store.queryCosts({ range, metric, grain, groupBy: [groupBy], filters: [], limit: topN }),
    store.totalCost(range, metric),
  ])

  // A monthly view whose range does not start on the 1st has partial buckets at
  // both ends, and a short final bar reads as a spending drop rather than as a
  // month that has not finished. Say so instead of letting the chart imply it.
  const hasPartialBuckets = grain === 'monthly' && !range.start.endsWith('-01')
  const bucketLabel = grain === 'monthly' ? t.explorer.averageMonthly : t.explorer.averageDaily

  const ranking = rank(result.rows, groupBy)
  const colorFor = buildColorScale(ranking.map((r) => r.key))
  const series = orderSeries(ranking, colorFor)
  const data = pivot(result.rows, groupBy)

  return (
    <>
      <PageHead
        title={t.explorer.title}
        description={t.explorer.description}
      />

      <QuickPicks options={quickPicks(meta)} active={rangeId} />

      <FilterBar
        showTopN
        years={quickPicks(meta).filter((id) => id.startsWith('y'))}
        extra={[
          {
            param: 'groupBy',
            label: t.explorer.groupBy,
            value: groupBy,
            options: GROUP_OPTIONS.map((column) => ({
              value: column,
              label: groupLabel(column),
            })),
          },
        ]}
      />

      <Card
        title={t.explorer.resultsTitle(metricLabel, groupLabel(groupBy))}
        subtitle={
          t.explorer.resultsSub(range.start, range.end, topN) +
          (hasPartialBuckets ? t.explorer.partialBuckets : '')
        }
      >
        <StackedColumns data={data} series={series} currency={currency} grain={grain} />
        <Legend series={series} />
        <TableView
          data={data}
          series={series}
          currency={currency}
          grain={grain}
          caption={t.explorer.resultsTitle(metricLabel, groupLabel(groupBy))}
        />
      </Card>

      <div style={{ marginTop: 16 }}>
        <Card
          title={t.explorer.rankedTitle}
          subtitle={t.explorer.rankedSub(fmt.currency(total))}
        >
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">{groupLabel(groupBy)}</th>
                  <th scope="col" style={{ textAlign: 'right' }}>
                    {metricLabel}
                  </th>
                  <th scope="col" style={{ textAlign: 'right' }}>
                    {t.common.share}
                  </th>
                  <th scope="col" style={{ textAlign: 'right' }}>
                    {bucketLabel}
                  </th>
                </tr>
              </thead>
              <tbody>
                {ranking.map((row) => (
                  <tr key={row.key}>
                    <td className="name">
                      <span className="swatch" style={{ background: colorFor(row.key) }} aria-hidden />
                      {row.key}
                    </td>
                    <td className="num">{fmt.currency(row.cost)}</td>
                    <td className="num">
                      {total > 0 ? fmt.percent(row.cost / total) : '—'}
                    </td>
                    <td className="num" style={{ color: 'var(--ink-muted)' }}>
                      {fmt.currency(row.cost / Math.max(1, data.length))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  )
}
