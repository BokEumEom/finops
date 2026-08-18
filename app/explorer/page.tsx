import { COLUMN_LABELS, COST_METRICS, isDimensionColumn, type DimensionColumn } from '@finops/focus'
import { Legend } from '@/components/chart/Legend'
import { StackedColumns } from '@/components/chart/StackedColumns'
import { TableView } from '@/components/chart/TableView'
import { Card, PageHead } from '@/components/ui/Card'
import { FilterBar } from '@/components/ui/FilterBar'
import { MAX_SERIES, buildColorScale, orderSeries } from '@/lib/colors'
import { formatCurrency, formatPercent } from '@/lib/format'
import { getPageContext, pivot, rank, type SearchParams } from '@/lib/page-data'
import { getSource } from '@/lib/source'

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
  const { range, grain, metric, currency } = context

  const requested = typeof params['groupBy'] === 'string' ? params['groupBy'] : undefined
  const groupBy: DimensionColumn =
    requested && isDimensionColumn(requested) ? requested : 'ServiceName'

  const store = getSource()
  const [result, total] = await Promise.all([
    store.queryCosts({ range, metric, grain, groupBy: [groupBy], filters: [], limit: MAX_SERIES }),
    store.totalCost(range, metric),
  ])

  // A monthly view whose range does not start on the 1st has partial buckets at
  // both ends, and a short final bar reads as a spending drop rather than as a
  // month that has not finished. Say so instead of letting the chart imply it.
  const hasPartialBuckets = grain === 'monthly' && !range.start.endsWith('-01')
  const bucketLabel = grain === 'monthly' ? 'Monthly average' : 'Daily average'

  const ranking = rank(result.rows, groupBy)
  const colorFor = buildColorScale(ranking.map((r) => r.key))
  const series = orderSeries(ranking, colorFor)
  const data = pivot(result.rows, groupBy)

  return (
    <>
      <PageHead
        title="Explorer"
        description="Pivot spend across any FOCUS dimension. The same query shape backs the MCP tools, so an agent can ask exactly what you can."
      />

      <FilterBar
        extra={[
          {
            param: 'groupBy',
            label: 'Group by',
            value: groupBy,
            options: GROUP_OPTIONS.map((column) => ({
              value: column,
              label: COLUMN_LABELS[column],
            })),
          },
        ]}
      />

      <Card
        title={`${COST_METRICS[metric].label} by ${COLUMN_LABELS[groupBy].toLowerCase()}`}
        subtitle={
          `${range.start} to ${range.end} · top ${MAX_SERIES} shown, remainder grouped as Other.` +
          (hasPartialBuckets ? ' The first and last buckets are partial months.' : '')
        }
      >
        <StackedColumns data={data} series={series} currency={currency} grain={grain} />
        <Legend series={series} />
        <TableView
          data={data}
          series={series}
          currency={currency}
          grain={grain}
          caption={`${COST_METRICS[metric].label} by ${COLUMN_LABELS[groupBy]} and period`}
        />
      </Card>

      <div style={{ marginTop: 16 }}>
        <Card
          title="Ranked totals"
          subtitle={`Sums to ${formatCurrency(total, currency)} across the period.`}
        >
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">{COLUMN_LABELS[groupBy]}</th>
                  <th scope="col" style={{ textAlign: 'right' }}>
                    {COST_METRICS[metric].label}
                  </th>
                  <th scope="col" style={{ textAlign: 'right' }}>
                    Share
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
                    <td className="num">{formatCurrency(row.cost, currency)}</td>
                    <td className="num">
                      {total > 0 ? formatPercent(row.cost / total) : '—'}
                    </td>
                    <td className="num" style={{ color: 'var(--ink-muted)' }}>
                      {formatCurrency(row.cost / Math.max(1, data.length), currency)}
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
