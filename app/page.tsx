import { COST_METRICS } from '@finops/focus'
import { BarList } from '@/components/chart/BarList'
import { Legend } from '@/components/chart/Legend'
import { StackedColumns } from '@/components/chart/StackedColumns'
import { TableView } from '@/components/chart/TableView'
import { TrendChart } from '@/components/chart/TrendChart'
import { Card, PageHead } from '@/components/ui/Card'
import { FilterBar } from '@/components/ui/FilterBar'
import { StatTile } from '@/components/ui/StatTile'
import { MAX_SERIES, OTHER_LABEL, buildColorScale, orderSeries } from '@/lib/colors'
import { formatCurrency, formatCurrencyCompact, formatPercent } from '@/lib/format'
import { getPageContext, pivot, rank, type SearchParams } from '@/lib/page-data'
import { previousRange } from '@/lib/ranges'
import { getSource } from '@/lib/source'
import { ExposureNotice, SeedNotice } from './seed-notice'

/** Cost data is never baked into the build. See app/anomalies/page.tsx. */
export const dynamic = 'force-dynamic'

export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>
}) {
  const context = await getPageContext(await searchParams)
  const { range, grain, metric, currency, meta } = context
  const store = getSource()
  const prior = previousRange(range)

  const [total, priorTotal, listTotal, billedTotal, trend, byService, priorByService, coverage, anomalies] =
    await Promise.all([
      store.totalCost(range, metric),
      store.totalCost(prior, metric),
      store.totalCost(range, 'ListCost'),
      store.totalCost(range, 'BilledCost'),
      store.queryCosts({ range, metric, grain, groupBy: [], filters: [] }),
      store.queryCosts({
        range,
        metric,
        grain,
        groupBy: ['ServiceName'],
        filters: [],
        limit: MAX_SERIES,
      }),
      store.queryCosts({ range: prior, metric, grain, groupBy: ['ServiceName'], filters: [] }),
      store.tagCoverage(range, metric, ['team', 'service', 'env']),
      store.listAnomalies(),
    ])

  const delta = priorTotal > 0 ? (total - priorTotal) / priorTotal : 0
  const dailyRunRate = total / Math.max(1, trend.rows.length)

  // Effective savings rate: how much the negotiated and committed rates actually
  // earn against public pricing. The single number that says whether the rate
  // optimization work is paying off.
  const effectiveSavingsRate = listTotal > 0 ? (listTotal - billedTotal) / listTotal : 0

  // Colour follows the entity: the ranking is taken once, here, and the same
  // assignment is reused by the chart, the legend, and the table.
  const serviceRanking = rank(byService.rows, 'ServiceName')
  const colorFor = buildColorScale(serviceRanking.map((s) => s.key))
  const series = orderSeries(serviceRanking, colorFor)
  const composition = pivot(byService.rows, 'ServiceName')

  const priorRanking = new Map(rank(priorByService.rows, 'ServiceName').map((s) => [s.key, s.cost]))
  const movers = serviceRanking
    .filter((s) => s.key !== OTHER_LABEL)
    .map((s) => ({ key: s.key, change: s.cost - (priorRanking.get(s.key) ?? 0) }))
    .filter((m) => Math.abs(m.change) > 1)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
    .slice(0, 6)

  const anomaliesInRange = anomalies.filter(
    (a) => a.startDate >= range.start && a.startDate < range.end,
  )
  const markers = anomaliesInRange.map((a) => ({
    period: a.startDate,
    label: `${a.serviceName}: ${a.cause}`,
  }))

  const coverageRatio =
    coverage.totalCost > 0 ? coverage.fullyTaggedCost / coverage.totalCost : 0

  return (
    <>
      <PageHead
        title="Overview"
        description={`Where the money went between ${range.start} and ${range.end}, measured as ${COST_METRICS[metric].label.toLowerCase()}.`}
      />

      <FilterBar />

      <ExposureNotice meta={meta} />
      <SeedNotice meta={meta} />

      <section
        className="card"
        style={{
          marginBottom: 16,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          flexWrap: 'wrap',
          gap: 28,
        }}
      >
        <div>
          <p className="stat-label">Total {COST_METRICS[metric].label.toLowerCase()}</p>
          <div className="hero-value">{formatCurrency(total, currency)}</div>
          <div className="stat-foot" style={{ marginTop: 10 }}>
            <span
              className={`delta ${delta > 0 ? 'delta-up' : delta < 0 ? 'delta-down' : 'delta-flat'}`}
            >
              <span aria-hidden>{delta > 0 ? '↑' : delta < 0 ? '↓' : '→'}</span>
              {formatPercent(Math.abs(delta))}
            </span>
            <span>
              vs the previous {trend.rows.length} {grain === 'monthly' ? 'months' : 'days'}
            </span>
          </div>
        </div>

        {/* The same money under three lenses. Showing them together is the point:
            billed reconciles with finance, effective allocates to teams, and the
            gap to list is what the discounting earned. */}
        <dl
          style={{
            display: 'flex',
            gap: 32,
            margin: 0,
            paddingBottom: 4,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {[
            { term: 'Billed', value: billedTotal, hint: 'on the invoice' },
            { term: 'Effective', value: total, hint: 'amortized to workloads' },
            { term: 'List', value: listTotal, hint: 'before discounts' },
          ].map((item) => (
            <div key={item.term}>
              <dt style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{item.term}</dt>
              <dd style={{ margin: '3px 0 0', fontSize: 17, fontWeight: 600 }}>
                {formatCurrencyCompact(item.value, currency)}
              </dd>
              <dd style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--ink-muted)' }}>
                {item.hint}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        <StatTile
          label={`${grain === 'monthly' ? 'Monthly' : 'Daily'} run rate`}
          value={formatCurrency(dailyRunRate, currency)}
          foot={<span>average over the period</span>}
        />
        <StatTile
          label="Allocatable cost"
          value={formatPercent(coverageRatio)}
          foot={
            <span>
              {formatCurrency(coverage.totalCost - coverage.fullyTaggedCost, currency)} unallocated
            </span>
          }
        />
        <StatTile
          label="Effective savings rate"
          value={formatPercent(effectiveSavingsRate)}
          foot={
            <span>
              {formatCurrency(listTotal - billedTotal, currency)} below list
            </span>
          }
        />
        <StatTile
          label="Anomalies detected"
          value={String(anomaliesInRange.length)}
          foot={
            <span>
              {formatCurrency(
                anomaliesInRange.reduce((sum, a) => sum + a.impact, 0),
                currency,
              )}{' '}
              estimated impact
            </span>
          }
        />
      </div>

      <div className="grid" style={{ marginBottom: 16 }}>
        <Card
          title={`${COST_METRICS[metric].label} trend`}
          subtitle={
            markers.length > 0
              ? `Vertical rules mark the ${markers.length} detected anomal${markers.length === 1 ? 'y' : 'ies'}.`
              : 'No anomalies detected in this period.'
          }
        >
          <TrendChart
            points={trend.rows.map((r) => ({ period: r.period, value: r.cost }))}
            markers={markers}
            currency={currency}
            grain={grain}
            label={COST_METRICS[metric].label}
          />
          <TableView
            data={trend.rows.map((r) => ({ period: r.period, values: { Total: r.cost } }))}
            series={[{ key: 'Total', color: 'var(--series-1)' }]}
            currency={currency}
            grain={grain}
            caption={`${COST_METRICS[metric].label} by period`}
          />
        </Card>
      </div>

      <div className="grid grid-2">
        <Card
          title="Composition by service"
          subtitle={`Top ${MAX_SERIES} services; everything else is grouped as Other.`}
        >
          <StackedColumns
            data={composition}
            series={series}
            currency={currency}
            grain={grain}
          />
          <Legend series={series} />
          <TableView
            data={composition}
            series={series}
            currency={currency}
            grain={grain}
            caption="Cost by service and period"
          />
        </Card>

        <Card
          title="Biggest movers"
          subtitle={`Change against the preceding ${range.start > prior.start ? 'equal-length' : ''} period, ${prior.start} to ${prior.end}.`}
        >
          <BarList
            currency={currency}
            showShare={false}
            emptyMessage="No service moved materially against the previous period."
            items={movers.map((m) => ({
              key: m.key,
              label: m.key,
              value: m.change,
              // Diverging: a cost increase is the warm pole, a decrease the cool one.
              color: m.change > 0 ? 'var(--series-8)' : 'var(--series-1)',
              note: m.change > 0 ? 'increase' : 'decrease',
            }))}
          />
          <p style={{ fontSize: 12, color: 'var(--ink-muted)', margin: '16px 0 0' }}>
            Totals are {formatCurrencyCompact(priorTotal, currency)} previous versus{' '}
            {formatCurrencyCompact(total, currency)} current.
          </p>
        </Card>
      </div>
    </>
  )
}
