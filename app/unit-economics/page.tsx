import {
  MIN_ELASTICITY_PERIODS,
  measureElasticity,
  unitEconomics,
  type BusinessMetric,
  type UnitEconomicsPeriod,
} from '@finops/core'
import { MultiLine } from '@/components/chart/MultiLine'
import { Card, PageHead } from '@/components/ui/Card'
import { FilterBar } from '@/components/ui/FilterBar'
import { ParamSelect } from '@/components/ui/ParamSelect'
import { StatTile } from '@/components/ui/StatTile'
import { SERIES_VARS } from '@/lib/colors'
import { readBusinessMetrics } from '@/lib/metrics-source'
import { getPageContext, type SearchParams } from '@/lib/page-data'
import { getSource } from '@/lib/source'

/** Cost data is never baked into the build. See app/anomalies/page.tsx. */
export const dynamic = 'force-dynamic'

/**
 * The screen that makes this a FinOps tool rather than a cost viewer.
 *
 * Every other view here answers "what did we spend". This one answers "was it
 * worth it", which is the only question that survives growth: a bill rising in
 * step with orders is the system working, and no amount of spend charting can
 * tell the two apart.
 *
 * Two rules govern the numbers:
 *
 *  1. **A period the metric does not fully cover is never given a ratio in the
 *     headline.** Business metrics lag cost — an orders export lands weekly, the
 *     bill updates daily — so dividing a full month of spend by two-thirds of
 *     its orders reports an efficiency collapse that did not happen.
 *  2. **Zero volume yields no figure**, not infinity and not zero.
 */
export default async function UnitEconomicsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>
}) {
  const params = await searchParams

  // The metrics file depends on nothing the page context resolves, so it is read
  // alongside it rather than after it. Only the cost query genuinely waits — it
  // needs the range the context decides.
  const [context, file] = await Promise.all([getPageContext(params), readBusinessMetrics()])
  const { range, grain, metric: costMetric, t, fmt, currency } = context

  if (!file.ok) {
    return (
      <>
        <PageHead title={t.unitEconomics.title} description={t.unitEconomics.description} />
        <Card title={file.malformed ? t.unitEconomics.malformed : t.unitEconomics.noData}>
          <p className="muted" style={{ marginBottom: 12 }}>
            {file.reason}
          </p>
          <h4 style={{ margin: '16px 0 8px' }}>{t.unitEconomics.setupTitle}</h4>
          <p className="muted" style={{ marginBottom: 12 }}>
            {t.unitEconomics.setupBody}
          </p>
          <pre className="code-block">{t.unitEconomics.setupExample}</pre>
          <p className="muted" style={{ marginTop: 12 }}>
            {t.unitEconomics.setupAggregation}
          </p>
        </Card>
      </>
    )
  }

  const requested = first(params, 'unit')
  const selected: BusinessMetric =
    file.metrics.find((m) => m.id === requested) ?? (file.metrics[0] as BusinessMetric)

  const result = await getSource().queryCosts({
    range,
    metric: costMetric,
    grain,
    groupBy: [],
    filters: [],
  })

  const report = unitEconomics(
    result.rows.map((row) => ({ period: row.period, cost: row.cost })),
    selected,
    { grain, range },
  )

  const usable = report.periods.filter((p) => p.costPerUnit !== undefined)
  const totalCost = report.periods.reduce((sum, p) => sum + p.cost, 0)
  const totalVolume = report.periods.reduce((sum, p) => sum + p.volume, 0)
  const latest = report.latestComplete

  /**
   * The elasticity fit, from the periods already on this page.
   *
   * No extra query, and no new grain. A partly-covered period carries a whole
   * period of cost against part of its volume, which drags the line toward
   * "cost is fixed" — the same rule the ratio above already holds, applied to
   * the regression that would otherwise inherit the distortion.
   *
   * How many points there are is decided by the range: 30d and 90d are daily,
   * 12m is twelve monthly points, and 6m is six — which is below the floor and
   * says so rather than fitting a line through it.
   */
  const elasticity = measureElasticity(
    report.periods
      .filter((period) => !period.partial)
      .map((period) => ({ period: period.period, cost: period.cost, volume: period.volume })),
  )

  return (
    <>
      <PageHead title={t.unitEconomics.title} description={t.unitEconomics.description} />

      <FilterBar />

      {file.metrics.length > 1 ? (
        <div style={{ marginBottom: 16 }}>
          <ParamSelect
            param="unit"
            label={t.unitEconomics.metric}
            value={selected.id}
            options={file.metrics.map((m) => ({ value: m.id, label: m.label }))}
          />
        </div>
      ) : null}

      {usable.length === 0 ? (
        <Card title={t.unitEconomics.noData}>
          <p className="muted">{t.unitEconomics.noOverlap}</p>
        </Card>
      ) : (
        <>
          <div className="grid grid-4" style={{ marginBottom: 16 }}>
            <StatTile
              label={t.unitEconomics.costPerUnit(selected.unit)}
              value={latest?.costPerUnit === undefined ? '—' : fmt.unitCost(latest.costPerUnit)}
              foot={
                <span>
                  {latest
                    ? t.unitEconomics.latestCompleteFoot(latest.period)
                    : t.unitEconomics.partial}
                </span>
              }
            />
            <StatTile
              label={t.unitEconomics.efficiency}
              value={
                latest?.changeFromPrevious === undefined
                  ? '—'
                  : fmt.signedPercent(latest.changeFromPrevious)
              }
              foot={<span>{efficiencyNote(latest, t)}</span>}
            />
            <StatTile
              label={t.unitEconomics.volume(selected.label)}
              value={fmt.count(Math.round(totalVolume))}
              foot={<span>{t.unitEconomics.volumeFoot}</span>}
            />
            <StatTile
              label={t.unitEconomics.spend}
              value={fmt.currency(totalCost)}
              foot={<span>{t.unitEconomics.spendFoot}</span>}
            />
          </div>

          <Card
            title={t.unitEconomics.elasticityTitle}
            subtitle={
              elasticity
                ? t.unitEconomics.elasticitySub(elasticity.periods, selected.unit, grain === 'daily')
                : t.unitEconomics.elasticityTooShort(MIN_ELASTICITY_PERIODS)
            }
          >
            {elasticity === undefined ? (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                {t.unitEconomics.elasticityUnavailable}
              </p>
            ) : (
              <>
                <p style={{ margin: '0 0 16px', fontSize: 14 }}>
                  {t.unitEconomics.posture[elasticity.posture]}
                </p>

                {/* Nothing but the fit when volume explains nothing. A floor and
                    a marginal rate printed beside "no posture is claimed" are
                    numbers a reader will take anyway. */}
                {elasticity.posture === 'unrelated' ? (
                  <div className="grid grid-2">
                    <StatTile
                      label={t.unitEconomics.elasticityFit}
                      value={fmt.percent(elasticity.fit)}
                      foot={<span>{t.unitEconomics.elasticityFitFoot}</span>}
                    />
                    <StatTile
                      label={t.unitEconomics.elasticityPeriods}
                      value={fmt.count(elasticity.periods)}
                      foot={<span>{t.unitEconomics.elasticityPeriodsFoot}</span>}
                    />
                  </div>
                ) : (
                  <div className="grid grid-4">
                    <StatTile
                      label={t.unitEconomics.elasticityFixed}
                      value={fmt.currency(elasticity.fixedCost)}
                      foot={
                        <span>
                          {t.unitEconomics.elasticityFixedFoot(fmt.percent(elasticity.fixedShare))}
                        </span>
                      }
                    />
                    <StatTile
                      label={t.unitEconomics.elasticityMarginal(selected.unit)}
                      value={fmt.unitCost(elasticity.marginalCost)}
                      foot={<span>{t.unitEconomics.elasticityMarginalFoot(selected.unit)}</span>}
                    />
                    <StatTile
                      label={t.unitEconomics.elasticityResponse}
                      value={fmt.percent(elasticity.elasticity)}
                      foot={<span>{t.unitEconomics.elasticityResponseFoot}</span>}
                    />
                    <StatTile
                      label={t.unitEconomics.elasticityFit}
                      value={fmt.percent(elasticity.fit)}
                      foot={<span>{t.unitEconomics.elasticityFitFoot}</span>}
                    />
                  </div>
                )}

                <p style={{ fontSize: 12, color: 'var(--ink-muted)', margin: '16px 0 0' }}>
                  {t.unitEconomics.elasticityHourly}
                </p>
              </>
            )}
          </Card>

          <Card
            title={t.unitEconomics.trendTitle(selected.unit)}
            subtitle={t.unitEconomics.trendSub}
          >
            <MultiLine
              data={usable.map((p) => ({
                period: p.period,
                values: { [t.unitEconomics.costPerUnit(selected.unit)]: p.costPerUnit ?? 0 },
              }))}
              series={[
                {
                  key: t.unitEconomics.costPerUnit(selected.unit),
                  color: SERIES_VARS[0] as string,
                },
              ]}
              currency={currency}
              grain={grain}
              valueKind="rate"
            />
          </Card>

          <Card title={t.unitEconomics.tableTitle}>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">{t.unitEconomics.colPeriod}</th>
                    <th scope="col" className="num">
                      {t.unitEconomics.colCost}
                    </th>
                    <th scope="col" className="num">
                      {t.unitEconomics.colVolume}
                    </th>
                    <th scope="col" className="num">
                      {t.unitEconomics.colPerUnit}
                    </th>
                    <th scope="col" className="num">
                      {t.unitEconomics.colChange}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {report.periods.map((period) => (
                    <tr key={period.period}>
                      <td>
                        {period.period}
                        {period.partial ? (
                          <span
                            className="pill"
                            style={{ marginLeft: 8 }}
                            title={t.unitEconomics.partialTitle(
                              period.coveredDays,
                              period.expectedDays,
                            )}
                          >
                            {t.unitEconomics.partial}
                          </span>
                        ) : null}
                      </td>
                      <td className="num">{fmt.currency(period.cost)}</td>
                      <td className="num">{fmt.count(Math.round(period.volume))}</td>
                      <td className="num">
                        {period.costPerUnit === undefined ? '—' : fmt.unitCost(period.costPerUnit)}
                      </td>
                      <td className="num">
                        {period.changeFromPrevious === undefined
                          ? '—'
                          : fmt.signedPercent(period.changeFromPrevious)}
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

function efficiencyNote(
  latest: UnitEconomicsPeriod | undefined,
  t: Awaited<ReturnType<typeof getPageContext>>['t'],
): string {
  const change = latest?.changeFromPrevious
  if (change === undefined) return t.unitEconomics.efficiencyFlat
  if (change < -0.001) return t.unitEconomics.efficiencyBetter
  if (change > 0.001) return t.unitEconomics.efficiencyWorse
  return t.unitEconomics.efficiencyFlat
}

function first(params: SearchParams, key: string): string | undefined {
  const value = params[key]
  return Array.isArray(value) ? value[0] : value
}
