import { BarList } from '@/components/chart/BarList'
import { Legend } from '@/components/chart/Legend'
import { MultiLine } from '@/components/chart/MultiLine'
import { SmallMultiples } from '@/components/chart/SmallMultiples'
import { StackedColumns } from '@/components/chart/StackedColumns'
import { TableView } from '@/components/chart/TableView'
import { Card, PageHead } from '@/components/ui/Card'
import { FilterBar } from '@/components/ui/FilterBar'
import { FindingList } from '@/components/ui/FindingList'
import { RangeBar } from '@/components/ui/RangeBar'
import { Segmented } from '@/components/ui/Segmented'
import { StatTile } from '@/components/ui/StatTile'
import Link from 'next/link'
import {
  buildFindings,
  daysUntil,
  groupByExpiry,
  quickWins,
  summarizeOptimizations,
} from '@finops/core'
import { OTHER_LABEL, buildColorScale, orderSeries } from '@/lib/colors'
import { volumeInRange, type VolumeInRange } from '@/lib/digest-source'
import { readBusinessMetrics } from '@/lib/metrics-source'
import { foldTopN, getPageContext, pivot, rank, type SearchParams } from '@/lib/page-data'
import { previousRange, quickPicks, rangeLength } from '@/lib/ranges'
import { getSource } from '@/lib/source'
import { ExposureNotice, SeedNotice } from './seed-notice'

/** Cost data is never baked into the build. See app/anomalies/page.tsx. */
export const dynamic = 'force-dynamic'

/** Movements worth a row. Past six the list stops being a summary. */
const MOVERS_SHOWN = 6

/** The trend is the headline chart on this page and gets the height to be one. */
const TREND_HEIGHT = 340

/**
 * A volume worth dividing by.
 *
 * `complete` is the whole rule: the metric covers every day of the window. A
 * window it only partly covers is not divided at all — see `unitCostInput`.
 */
function usable(volume: VolumeInRange | undefined): volume is VolumeInRange {
  return volume !== undefined && volume.complete && volume.volume > 0
}

export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>
}) {
  const params = await searchParams
  const context = await getPageContext(params)
  const { range, grain, metric, currency, meta, rangeId, t, fmt, topN, months, bounds } = context
  const metricLabel = t.metrics[metric]
  const store = getSource()
  const prior = previousRange(range)

  // The reference report's 합계만 / 서비스별 분해. One chart, two encodings of the
  // same bars — not two charts, which is what this page shipped and which meant
  // the totals and the composition could be read as different measurements.
  const stacked = params['trend'] !== 'total'

  // Overlaid by default: the shared money axis is the comparison the reference
  // report asks for, and it is the right answer whenever the five services are
  // within an order of magnitude of each other. Panels are for when they are
  // not — which is the live account exactly, where CloudWatch dominates and the
  // other four are flat lines along the bottom. Same data, different question,
  // and the subtitle changes with the choice so neither reading is silent.
  const panels = params['top'] === 'panels'

  const [total, priorTotal, listTotal, billedTotal, trend, byService, priorByService, coverage, anomalies, commitmentReport, budgets, optimizationReport, metrics] =
    await Promise.all([
      store.totalCost(range, metric),
      // The prior window can fall outside what the provider keeps — the year
      // before a twelve-month range is twenty-four months back and Cost Explorer
      // holds thirteen. Losing the comparison must not lose the dashboard.
      store.totalCost(prior, metric).catch(() => null),
      store.totalCost(range, 'ListCost'),
      store.totalCost(range, 'BilledCost'),
      store.queryCosts({ range, metric, grain, groupBy: [], filters: [] }),
      // No limit: the key-changes card diffs this against the prior window and
      // needs every service on both sides. Folding for the chart happens below,
      // and costs no extra request. See foldTopN.
      store.queryCosts({ range, metric, grain, groupBy: ['ServiceName'], filters: [] }),
      store
        .queryCosts({ range: prior, metric, grain, groupBy: ['ServiceName'], filters: [] })
        .catch(() => ({ rows: [] })),
      store.tagCoverage(range, metric, ['team', 'service', 'env']),
      store.listAnomalies(),
      store.commitments(range, grain),
      // Budgets is the AWS Budgets API, not Cost Explorer — no per-request
      // charge. A failure costs its own findings and nothing else, the same way
      // the missing prior total does above.
      store.listBudgets().catch(() => []),
      // Cost Optimization Hub is free. An unenrolled account returns a report
      // with `unavailable` set rather than throwing, which yields no finding.
      store.optimizations().catch(() => null),
      // A local file, not a provider call — but it joins this wave rather than
      // following it, because a read that waits on a range it does not use is a
      // waterfall for nothing. A file that is missing or malformed costs the one
      // finding that reads it and nothing else on the page.
      readBusinessMetrics().catch(() => null),
    ])

  const hasComparison = priorTotal !== null && priorTotal > 0
  const delta = hasComparison ? (total - (priorTotal ?? 0)) / (priorTotal ?? 1) : 0
  // Divided by the length of the window, not by the rows that came back. Both
  // sources drop empty buckets, so a quiet weekend would shrink the denominator
  // and overstate the rate — which is the error §9 already records once, as "the
  // monthly rate divided by period count".
  const periods = rangeLength(range, grain)
  const dailyRunRate = total / Math.max(1, periods)

  // One label, two places: the hero says what the delta is measured against and
  // the findings card says what its sentences are measured against. They are the
  // same window and were separately derived, which is how they could disagree.
  const windowLabel = grain === 'monthly' ? t.common.months(periods) : t.common.days(periods)

  // Effective savings rate: how much the negotiated and committed rates actually
  // earn against public pricing. The single number that says whether the rate
  // optimization work is paying off.
  const effectiveSavingsRate = listTotal > 0 ? (listTotal - billedTotal) / listTotal : 0

  // Colour follows the entity: the ranking is taken once, here, and the same
  // assignment is reused by the chart, the legend, and the table.
  const charted = foldTopN(byService.rows, 'ServiceName', topN, OTHER_LABEL)
  const serviceRanking = rank(charted, 'ServiceName')
  const colorFor = buildColorScale(serviceRanking.map((s) => s.key))
  const series = orderSeries(serviceRanking, colorFor)
  const composition = pivot(charted, 'ServiceName')

  // Taken once and handed to whichever encoding is showing, so the two cannot
  // draw different sets of five.
  const topServices = series.filter((s) => s.key !== OTHER_LABEL).slice(0, 5)

  const totalSeries = [{ key: t.common.total, color: 'var(--series-1)' }]
  const totalBuckets = trend.rows.map((r) => ({
    period: r.period,
    values: { [t.common.total]: r.cost },
  }))

  // Both sides unfolded, and the union of their keys — so a service that ended
  // is a large decrease rather than an absence, which is the movement most worth
  // seeing and the one this card used to drop.
  const currentCosts = new Map(rank(byService.rows, 'ServiceName').map((s) => [s.key, s.cost]))
  const priorCosts = new Map(rank(priorByService.rows, 'ServiceName').map((s) => [s.key, s.cost]))

  const movers = [...new Set([...currentCosts.keys(), ...priorCosts.keys()])]
    .filter((key) => key !== OTHER_LABEL)
    .map((key) => ({ key, change: (currentCosts.get(key) ?? 0) - (priorCosts.get(key) ?? 0) }))
    .filter((m) => Math.abs(m.change) > 1)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
    .slice(0, MOVERS_SHOWN)

  const anomaliesInRange = anomalies.filter(
    (a) => a.startDate >= range.start && a.startDate < range.end,
  )
  // A marker has to key on the bucket, not on the day. On a monthly axis the
  // buckets are `2026-07` and an anomaly dated `2026-07-14` matched nothing, so
  // the subtitle promised vertical rules the chart never drew.
  const markers = anomaliesInRange.map((a) => ({
    period: grain === 'monthly' ? a.startDate.slice(0, 7) : a.startDate,
    label: `${a.serviceName}: ${a.cause}`,
  }))

  const coverageRatio =
    coverage.totalCost > 0 ? coverage.fullyTaggedCost / coverage.totalCost : 0

  // The only figure on this page with a date attached. It replaces the anomaly
  // count, which was already the headline of its own screen — a tile that
  // repeats a number one click away is spending the most valuable space on the
  // dashboard to say nothing new.
  const expiryGroups = groupByExpiry(commitmentReport.commitments, meta.endDate)
  const nextCliff = expiryGroups[0]

  const optimizationSummary =
    optimizationReport === null || optimizationReport.optimizations.length === 0
      ? undefined
      : {
          identifiedMonthly: summarizeOptimizations(optimizationReport.optimizations)
            .totalMonthlySavings,
          quickWinMonthly: quickWins(optimizationReport.optimizations).reduce(
            (sum, win) => sum + win.monthlySavings,
            0,
          ),
        }

  // Cost per unit of business output — the one finding that survives growth,
  // and it costs nothing to add: both totals are already on this page and the
  // volume is a file on disk.
  //
  // Same selection as /unit-economics, so the two screens name the same metric
  // when a `unit` param travels between them, and the first one otherwise.
  const requestedUnit = params['unit']
  const unitMetric = metrics?.ok
    ? metrics.metrics.find(
        (m) => m.id === (Array.isArray(requestedUnit) ? requestedUnit[0] : requestedUnit),
      ) ?? metrics.metrics[0]
    : undefined

  const unitVolume = unitMetric ? volumeInRange(unitMetric, range) : undefined
  const priorUnitVolume = unitMetric ? volumeInRange(unitMetric, prior) : undefined

  // Both windows, whole, or nothing. `volumeInRange` holds the same rule
  // /unit-economics does — a window the metric only partly covers is never
  // divided — and the reason this returns rather than marks is that there is
  // one ratio here, over the whole window, with nowhere to put a mark. Dividing
  // six months of spend by four months of orders reports an efficiency collapse
  // that did not happen, on a line that reads like a fact.
  //
  // The comparison window is the hero's, so the window this sentence names is
  // the one the delta above it was measured against. A prior window the file
  // does not reach yields no finding at all: "no earlier figure" and "the metric
  // did not move" are different statements, and silence is the only one of the
  // two this list can say honestly.
  const unitCostInput =
    unitMetric !== undefined && priorTotal !== null && usable(unitVolume) && usable(priorUnitVolume)
      ? {
          label: unitMetric.label,
          unit: unitMetric.unit,
          current: total / unitVolume.volume,
          previous: priorTotal / priorUnitVolume.volume,
          volume: unitVolume.volume,
        }
      : undefined

  const findings = buildFindings({
    total,
    ...(priorTotal !== null ? { previousTotal: priorTotal } : {}),
    // Elapsed days, not bucket count. `DateRange` is half-open — inclusive
    // start, exclusive end — so this is exactly the length of the window. A
    // monthly-grain range has partial buckets at each end, and dividing by
    // their number is the error §9 records twice.
    days: daysUntil(range.end, range.start),
    current: currentCosts,
    previous: priorCosts,
    anomaliesInPeriod: anomaliesInRange,
    coverage: { totalCost: coverage.totalCost, fullyTaggedCost: coverage.fullyTaggedCost },
    expiry: expiryGroups,
    budgets,
    ...(optimizationSummary ? { optimization: optimizationSummary } : {}),
    ...(unitCostInput ? { unitCost: unitCostInput } : {}),
  })

  return (
    <>
      <PageHead
        title={t.overview.title}
        description={t.overview.description(range.start, range.end, metricLabel)}
      />

      <RangeBar options={quickPicks(meta)} active={rangeId} months={months} bounds={bounds} />

      <FilterBar showTopN />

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
          <p className="stat-label">{t.overview.heroLabel(metricLabel)}</p>
          <div className="hero-value">{fmt.currency(total)}</div>
          <div className="stat-foot" style={{ marginTop: 10 }}>
            <span
              className={`delta ${delta > 0 ? 'delta-up' : delta < 0 ? 'delta-down' : 'delta-flat'}`}
              hidden={!hasComparison}
            >
              <span aria-hidden>{delta > 0 ? '↑' : delta < 0 ? '↓' : '→'}</span>
              {fmt.percent(Math.abs(delta))}
            </span>
            <span>
              {t.overview.versus(windowLabel)}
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
            { term: t.overview.lensBilled, value: billedTotal, hint: t.overview.lensBilledHint },
            { term: t.overview.lensEffective, value: total, hint: t.overview.lensEffectiveHint },
            { term: t.overview.lensList, value: listTotal, hint: t.overview.lensListHint },
          ].map((item) => (
            <div key={item.term}>
              <dt style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{item.term}</dt>
              <dd style={{ margin: '3px 0 0', fontSize: 17, fontWeight: 600 }}>
                {fmt.compact(item.value)}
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
          label={grain === 'monthly' ? t.overview.runRateMonthly : t.overview.runRateDaily}
          value={fmt.currency(dailyRunRate)}
          foot={<span>{t.overview.runRateFoot}</span>}
        />
        <StatTile
          label={t.overview.allocatable}
          value={fmt.percent(coverageRatio)}
          foot={
            <span>
              {t.overview.allocatableFoot(
                fmt.currency(coverage.totalCost - coverage.fullyTaggedCost),
              )}
            </span>
          }
        />
        <StatTile
          label={t.overview.savingsRate}
          value={fmt.percent(effectiveSavingsRate)}
          foot={<span>{t.overview.savingsRateFoot(fmt.currency(listTotal - billedTotal))}</span>}
        />
        {nextCliff ? (
          <StatTile
            label={t.overview.nextExpiry}
            value={t.commitments.daysRemaining(nextCliff.daysRemaining)}
            foot={
              <Link href="/commitments" style={{ color: 'inherit' }}>
                {t.overview.nextExpiryFoot(
                  nextCliff.commitments.length,
                  fmt.currency(nextCliff.monthlyCommitment),
                )}
              </Link>
            }
          />
        ) : (
          <StatTile
            label={t.overview.anomaliesDetected}
            value={fmt.count(anomaliesInRange.length)}
            foot={
              <span>
                {t.overview.anomaliesFoot(
                  fmt.currency(anomaliesInRange.reduce((sum, a) => sum + a.impact, 0)),
                )}
              </span>
            }
          />
        )}
      </div>

      <div style={{ marginBottom: 16 }}>
        <Card title={t.overview.findingsTitle} subtitle={t.overview.findingsSub}>
          <FindingList
            findings={findings}
            t={t}
            fmt={fmt}
            window={windowLabel}
          />
        </Card>
      </div>

      <div className="grid" style={{ marginBottom: 16 }}>
        <Card
          title={t.overview.trendTitle(grain)}
          subtitle={`${t.overview.trendSub(metricLabel)}${
            markers.length > 0 ? ` ${t.overview.trendMarkers(markers.length)}` : ''
          }`}
          action={
            <Segmented
              param="trend"
              value={stacked ? 'stack' : 'total'}
              label={t.filtersExtra.breakdown}
              options={[
                { value: 'total', label: t.filtersExtra.totalOnly },
                { value: 'stack', label: t.filtersExtra.byService },
              ]}
            />
          }
        >
          <StackedColumns
            data={stacked ? composition : totalBuckets}
            series={stacked ? series : totalSeries}
            markers={markers}
            currency={currency}
            grain={grain}
            height={TREND_HEIGHT}
          />
          {stacked ? <Legend series={series} /> : null}
          <TableView
            data={stacked ? composition : totalBuckets}
            series={stacked ? series : totalSeries}
            currency={currency}
            grain={grain}
            caption={t.overview.trendTitle(grain)}
          />
        </Card>
      </div>

      <div className="grid grid-2" style={{ marginBottom: 16 }}>
        <Card
          title={t.overview.topServicesTitle}
          subtitle={panels ? t.overview.topServicesPanelsSub : t.overview.topServicesSub}
          action={
            <Segmented
              param="top"
              value={panels ? 'panels' : 'overlay'}
              label={t.filtersExtra.layout}
              options={[
                { value: 'overlay', label: t.filtersExtra.overlaid },
                { value: 'panels', label: t.filtersExtra.separate },
              ]}
            />
          }
        >
          {panels ? (
            <SmallMultiples data={composition} series={topServices} currency={currency} grain={grain} />
          ) : (
            <>
              <MultiLine
                data={composition}
                series={topServices}
                currency={currency}
                grain={grain}
              />
              <Legend series={topServices} />
            </>
          )}
        </Card>

        <Card title={t.overview.rankingTitle} subtitle={t.overview.rankingSub}>
          <BarList
            currency={currency}
            items={series
              .filter((s) => s.key !== OTHER_LABEL)
              .map((s) => ({
                key: s.key,
                label: s.key,
                value: serviceRanking.find((r) => r.key === s.key)?.cost ?? 0,
                color: s.color,
              }))}
            emptyMessage={t.common.noData}
          />
        </Card>
      </div>

      <Card
        title={t.overview.moversTitle}
        subtitle={t.overview.moversSub(prior.start, prior.end)}
      >
        <BarList
          currency={currency}
          showShare={false}
          emptyMessage={t.common.noData}
          items={movers.map((m) => ({
            key: m.key,
            label: m.key,
            value: m.change,
            // Diverging: a cost increase is the warm pole, a decrease the cool one.
            color: m.change > 0 ? 'var(--series-8)' : 'var(--series-1)',
            note: m.change > 0 ? t.overview.moverUp : t.overview.moverDown,
          }))}
        />
        <p style={{ fontSize: 12, color: 'var(--ink-muted)', margin: '16px 0 0' }}>
          {hasComparison
            ? t.overview.moversTotals(fmt.compact(priorTotal ?? 0), fmt.compact(total))
            : t.overview.noComparison}
        </p>
      </Card>
    </>
  )
}
