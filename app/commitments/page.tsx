import {
  EXPIRY_WARNING_DAYS,
  averageRatio,
  commitmentState,
  daysUntil,
  expiryImpact,
  groupByExpiry,
  recentMonthlyRates,
  summarizeLoss,
  summarizeRecommendations,
  type Commitment,
  type CommitmentGap,
  type PurchaseRecommendation,
  type PaymentOption,
} from '@finops/core'
import type { Dictionary } from '@/lib/i18n/dictionaries/en'
import { Legend } from '@/components/chart/Legend'
import { RatioChart, RatioTableView } from '@/components/chart/RatioChart'
import { StackedColumns } from '@/components/chart/StackedColumns'
import { Card, PageHead } from '@/components/ui/Card'
import { FilterBar } from '@/components/ui/FilterBar'
import { ParamSelect } from '@/components/ui/ParamSelect'
import { RangeBar } from '@/components/ui/RangeBar'
import { SectionHead } from '@/components/ui/SectionHead'
import { StatTile } from '@/components/ui/StatTile'
import { STATUS_COLORS, buildColorScale, orderSeries } from '@/lib/colors'
import { getPageContext, pivot, rank, type SearchParams } from '@/lib/page-data'
import { getSource } from '@/lib/source'
import { quickPicks } from '@/lib/ranges'

/** Cost data is never baked into the build. See app/anomalies/page.tsx. */
export const dynamic = 'force-dynamic'

/**
 * Usage types to stack before folding the rest into Other.
 *
 * Lower than the page-wide Top N: one service's usage types are a long tail of
 * near-identical strings, and past six bands the chart stops answering "what
 * grew" and starts asking the reader to match colours to a legend.
 */
const USAGE_TYPES_CHARTED = 6

/** Shared by the two deep-dive charts so the row has no void in either card. */
const DEEP_DIVE_HEIGHT = 300

/**
 * Commitments — the one screen with a deadline on it.
 *
 * Ordered by urgency rather than by tidiness: what is about to lapse comes
 * first, then whether the current book is the right size, then the inventory.
 * A practitioner who reads only the first card should still have learned the
 * thing that costs money to miss.
 */
export default async function CommitmentsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>
}) {
  const params = await searchParams
  const context = await getPageContext(params)
  const { range, grain, metric, meta, rangeId, t, fmt, months, bounds } = context

  const store = getSource()
  const [report, byService] = await Promise.all([
    store.commitments(range, grain),
    store.queryCosts({ range, metric, grain, groupBy: ['ServiceName'], filters: [] }),
  ])
  const today = meta.endDate

  // The deep dive is about *one* service, and which one is a property of the
  // estate rather than of AWS. The reference report hard-codes RDS because RDS
  // was that account's problem; deriving it means the card lands on whatever the
  // problem actually is — and keeps working when a second provider arrives.
  const services = rank(byService.rows, 'ServiceName')
  const requested = typeof params['service'] === 'string' ? params['service'] : undefined
  const focusService = services.find((s) => s.key === requested)?.key ?? services[0]?.key

  const usage = focusService
    ? await store.queryCosts({
        range,
        metric,
        grain,
        groupBy: ['PricingUnit'],
        filters: [{ column: 'ServiceName', operator: 'in', values: [focusService] }],
        limit: USAGE_TYPES_CHARTED,
      })
    : { rows: [] }

  const usageRanking = rank(usage.rows, 'PricingUnit')
  const usageColorFor = buildColorScale(usageRanking.map((u) => u.key))
  const usageSeries = orderSeries(usageRanking, usageColorFor)
  const usageByPeriod = pivot(usage.rows, 'PricingUnit')

  const cliffs = groupByExpiry(report.commitments, today)
  const loss = summarizeLoss(report.periods)

  // The recent rate, not the window average. "What happens next month" is a
  // question about now: averaging twelve months folded in a period when the
  // estate was half its size and $80/month of commitment was going unused, and
  // understated the exposure by a factor of five.
  //
  // Whether the last bucket is partial is a property of the range, not a
  // guess: a monthly range ending on the 1st has a complete final month.
  const partialFinalPeriod = grain === 'monthly' ? !range.end.endsWith('-01') : false
  const rates = recentMonthlyRates(report.periods, { excludeLast: partialFinalPeriod })

  const avgCoverage = averageRatio(report.periods, (p) => p.coverage)
  const avgUtilization = averageRatio(report.periods, (p) => p.utilization)

  const periods = report.periods.map((p) => p.period)
  const ratioSeries = [
    {
      key: t.commitments.coverage,
      color: 'var(--series-1)',
      values: report.periods.map((p) => p.coverage),
    },
    {
      key: t.commitments.utilization,
      color: 'var(--series-3)',
      values: report.periods.map((p) => p.utilization),
    },
  ]

  // Red against blue, not red against pink.
  //
  // The first pair (series-8 + series-5) scored ΔE 13.2 for normal vision,
  // below the 15 floor — two colours a full-colour-vision reader has to work to
  // separate, on the one chart whose whole point is that the two quantities are
  // different. series-8 + series-1 clears every check in both themes.
  const lossSeries = [
    { key: t.commitments.unusedCommitment, color: 'var(--series-8)' },
    { key: t.commitments.uncoveredOnDemand, color: 'var(--series-1)' },
  ]

  const recommendations = report.recommendations ?? []
  const recommendationTotal = summarizeRecommendations(recommendations)

  const paymentLabels: Record<PaymentOption, string> = {
    NoUpfront: t.commitments.paymentNoUpfront,
    PartialUpfront: t.commitments.paymentPartialUpfront,
    AllUpfront: t.commitments.paymentAllUpfront,
    Unknown: t.commitments.paymentUnknown,
  }

  const stateLabels = {
    active: t.commitments.stateActive,
    expiring: t.commitments.stateExpiring,
    expired: t.commitments.stateExpired,
    queued: t.commitments.stateQueued,
  }

  return (
    <>
      <PageHead title={t.commitments.title} description={t.commitments.description} />

      <RangeBar options={quickPicks(meta)} active={rangeId} months={months} bounds={bounds} />

      <FilterBar
        showMetric={false}
      />

      {report.unavailable ? (
        <div
          className="notice"
          style={{ marginBottom: 16, borderLeftColor: 'var(--warning)' }}
          role="status"
        >
          <span aria-hidden style={{ lineHeight: 1.4 }}>
            ◆
          </span>
          {/* A lookup rather than a ternary. The ternary sent every code it did
              not name to the reservation-utilization sentence, so a third gap
              would have explained itself as the wrong thing while typechecking.
              A `Record` over the union fails to compile until a new code has
              something to say — the same guarantee the findings switch has. */}
          <p style={{ margin: 0 }}>{gapNotice(t)[report.unavailable]}</p>
        </div>
      ) : null}

      {/* The deadline, first and loudest. */}
      {cliffs.map((cliff) => {
        const impact = expiryImpact(
          cliff.commitments,
          report.commitments,
          rates.savings,
          rates.unusedCommitment,
        )

        return (
          <div
            key={cliff.endDate}
            className="notice"
            style={{ marginBottom: 16, borderLeftColor: 'var(--critical)' }}
            role="alert"
          >
            <span aria-hidden style={{ lineHeight: 1.4 }}>
              ◆
            </span>
            <div style={{ minWidth: 0 }}>
              <p style={{ margin: 0 }}>
                <strong>
                  {t.commitments.cliffHeadline(cliff.commitments.length, fmt.dayLong(cliff.endDate))}
                </strong>{' '}
                <span className="badge" style={{ marginLeft: 4 }}>
                  <span
                    className="badge-dot"
                    style={{ background: STATUS_COLORS.critical }}
                    aria-hidden
                  />
                  {t.commitments.daysRemaining(cliff.daysRemaining)}
                </span>
              </p>
              <p style={{ margin: '6px 0 0' }}>
                {t.commitments.cliffBody(
                  fmt.currency(cliff.monthlyCommitment),
                  fmt.currency(impact.monthlyIncrease),
                )}
              </p>
              <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--ink-muted)' }}>
                {t.commitments.impactEstimated} {t.commitments.cliffAction}
              </p>
            </div>
          </div>
        )
      })}

      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        <StatTile
          label={t.commitments.coverageStat}
          value={avgCoverage === undefined ? '—' : fmt.percent(avgCoverage)}
          foot={<span>{t.commitments.coverageFoot}</span>}
        />
        <StatTile
          label={t.commitments.utilizationStat}
          value={avgUtilization === undefined ? '—' : fmt.percent(avgUtilization)}
          foot={<span>{t.commitments.utilizationFoot}</span>}
        />
        <StatTile
          label={t.commitments.unusedCommitment}
          value={fmt.currency(loss.unusedCommitment)}
          foot={<span>{t.commitments.unusedFoot}</span>}
        />
        <StatTile
          label={t.commitments.uncoveredOnDemand}
          value={fmt.currency(loss.uncoveredOnDemand)}
          foot={<span>{t.commitments.uncoveredFoot}</span>}
        />
      </div>

      {/*
        The section is not named after the service.

        Naming it "{largest service} · commitment deep dive" produced
        "AmazonCloudWatch · 약정 심층 분석" against the real account — and
        CloudWatch is not eligible for a Savings Plan at all. The reference
        report says "RDS · 약정 심층 분석" because RDS was that estate's driver,
        which is a fact about that estate, not a heading this page can derive.
      */}
      <SectionHead title={t.commitments.deepDiveSection} note={t.commitments.deepDiveNote} />

      {/*
        The service picker sits here rather than in the card header: the select
        is as wide as its longest option ("Amazon Managed Streaming for Apache
        Kafka"), which in a half-width header crushed the title beside it.
      */}
      <div className="fgroup" style={{ margin: '0 0 14px' }}>
        <ParamSelect
          param="service"
          label={t.commitments.breakdownService}
          value={focusService ?? ''}
          options={services.map((s) => ({ value: s.key, label: s.key }))}
        />
      </div>

      {/*
        What grew, and coverage/utilization, side by side.

        The pair is the point: commitment posture is only actionable once you
        know whether the underlying spend moved because instances were added or
        because storage and I/O grew. The first is a commitment question; the
        second is not, and buying against it wastes the money twice.
      */}
      <div className="grid grid-2" style={{ marginBottom: 16 }}>
        <Card
          title={t.commitments.breakdownTitle(focusService ?? '')}
          subtitle={t.commitments.breakdownSub}
        >
          {usageByPeriod.length === 0 ? (
            <p style={{ color: 'var(--ink-muted)', fontSize: 13, margin: 0 }}>
              {t.commitments.breakdownEmpty}
            </p>
          ) : (
            <>
              <StackedColumns
                data={usageByPeriod}
                series={usageSeries}
                currency={meta.currency}
                grain={grain}
                height={DEEP_DIVE_HEIGHT}
              />
              <Legend series={usageSeries} />
            </>
          )}
        </Card>

        {/*
          Coverage and utilization share one percentage axis. That is the whole
          point of putting them together — two ratios of the same kind, directly
          comparable, and never a second y-axis.
        */}
        <Card title={t.commitments.coverageTitle} subtitle={t.commitments.coverageSub}>
          <RatioChart periods={periods} series={ratioSeries} grain={grain} height={DEEP_DIVE_HEIGHT} />
          <Legend series={ratioSeries} />
          <RatioTableView
            periods={periods}
            series={ratioSeries}
            grain={grain}
            caption={t.commitments.coverageTitle}
          />
        </Card>
      </div>

      {/*
        The two losses over time, side by side on one money axis. The reference
        estate's pair crossed over: too much commitment through late 2025, too
        little from mid-2026. A single netted figure would have shown a flat line
        through the middle of that and recommended nothing.
      */}
      <div className="grid" style={{ marginBottom: 16 }}>
        <Card title={t.commitments.lossChartTitle} subtitle={t.commitments.lossChartSub}>
          <StackedColumns
            data={report.periods.map((p) => ({
              period: p.period,
              values: {
                [t.commitments.unusedCommitment]: p.unusedCommitment,
                [t.commitments.uncoveredOnDemand]: p.uncoveredOnDemand,
              },
            }))}
            series={lossSeries}
            currency={meta.currency}
            grain={grain}
          />
          <Legend series={lossSeries} />
        </Card>
      </div>

      <div className="grid grid-2" style={{ marginBottom: 16 }}>
        <Card title={t.commitments.lossTitle} subtitle={t.commitments.lossSub}>
          <p style={{ margin: '0 0 14px', fontSize: 13.5, color: 'var(--ink-2)' }}>
            <strong>
              {loss.posture === 'over-committed'
                ? t.commitments.postureOver
                : loss.posture === 'under-committed'
                  ? t.commitments.postureUnder
                  : t.commitments.postureBalanced}
            </strong>
          </p>
          <dl style={{ display: 'grid', gap: 12, margin: 0 }}>
            {[
              {
                term: t.commitments.unusedCommitment,
                value: loss.unusedCommitment,
                hint: t.commitments.unusedFoot,
                color: 'var(--series-8)',
              },
              {
                term: t.commitments.uncoveredOnDemand,
                value: loss.uncoveredOnDemand,
                hint: t.commitments.uncoveredFoot,
                color: 'var(--series-1)',
              },
              {
                term: t.commitments.savings,
                value: loss.savings,
                hint: t.commitments.savingsFoot,
                color: 'var(--series-3)',
              },
            ].map((item) => (
              <div
                key={item.term}
                style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}
              >
                <span className="swatch" style={{ background: item.color }} aria-hidden />
                <dt style={{ fontSize: 13, color: 'var(--ink-2)', flex: 1 }}>
                  {item.term}
                  <span style={{ display: 'block', fontSize: 11.5, color: 'var(--ink-muted)' }}>
                    {item.hint}
                  </span>
                </dt>
                <dd
                  style={{
                    margin: 0,
                    fontSize: 16,
                    fontWeight: 600,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {fmt.currency(item.value)}
                </dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card
          title={t.commitments.expiryTitle}
          subtitle={t.commitments.expirySub(EXPIRY_WARNING_DAYS)}
        >
          {cliffs.length === 0 ? (
            <p style={{ color: 'var(--ink-muted)', fontSize: 13, margin: 0 }}>
              {t.commitments.expiryNone}
            </p>
          ) : (
            <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 12 }}>
              {cliffs.map((cliff) => (
                <li key={cliff.endDate}>
                  <div
                    style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}
                  >
                    <strong style={{ fontSize: 13.5 }}>{fmt.dayLong(cliff.endDate)}</strong>
                    <span style={{ fontSize: 13.5, fontVariantNumeric: 'tabular-nums' }}>
                      {fmt.currency(cliff.monthlyCommitment)}
                    </span>
                  </div>
                  <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--ink-muted)' }}>
                    {t.commitments.daysRemaining(cliff.daysRemaining)} ·{' '}
                    {cliff.commitments.map((c) => c.type).join(', ')}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card
        title={t.commitments.inventoryTitle}
        subtitle={t.commitments.inventorySub(report.commitments.length)}
      >
        {report.commitments.length === 0 ? (
          <p style={{ color: 'var(--ink-muted)', fontSize: 13, margin: 0 }}>
            {t.commitments.empty}
          </p>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">{t.commitments.colType}</th>
                  <th scope="col">{t.commitments.colScope}</th>
                  <th scope="col" style={{ textAlign: 'right' }}>
                    {t.commitments.colQuantity}
                  </th>
                  <th scope="col">{t.commitments.colPayment}</th>
                  <th scope="col" style={{ textAlign: 'right' }}>
                    {t.commitments.colMonthly}
                  </th>
                  <th scope="col">{t.commitments.colEnds}</th>
                  <th scope="col" style={{ textAlign: 'right' }}>
                    {t.commitments.colRemaining}
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.commitments.map((commitment) => (
                  <CommitmentRow
                    key={commitment.id}
                    commitment={commitment}
                    today={today}
                    stateLabel={stateLabels[commitmentState(commitment, today)]}
                    paymentLabel={paymentLabels[commitment.paymentOption]}
                    expiredLabel={t.commitments.expired}
                    formatCurrencyValue={fmt.currency}
                    formatDate={fmt.dayLong}
                    formatCount={fmt.count}
                    daysLabel={t.commitments.daysRemaining}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div style={{ marginTop: 16 }}>
        <Card
          title={t.recommendations.title}
          subtitle={t.recommendations.sub(
            recommendations[0]?.lookbackDays ?? 60,
            recommendations[0]?.termYears ?? 1,
          )}
        >
          {recommendations.length === 0 ? (
            <p style={{ color: 'var(--ink-muted)', fontSize: 13, margin: 0 }}>
              {t.recommendations.none}
            </p>
          ) : (
            <>
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th scope="col">{t.recommendations.colTarget}</th>
                      <th scope="col" style={{ textAlign: 'right' }}>
                        {t.recommendations.colQuantity}
                      </th>
                      <th scope="col" style={{ textAlign: 'right' }}>
                        {t.recommendations.colOnDemand}
                      </th>
                      <th scope="col" style={{ textAlign: 'right' }}>
                        {t.recommendations.colCommitment}
                      </th>
                      <th scope="col" style={{ textAlign: 'right' }}>
                        {t.recommendations.colSavings}
                      </th>
                      <th scope="col" style={{ textAlign: 'right' }}>
                        {t.recommendations.colRate}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {recommendations.map((rec: PurchaseRecommendation) => (
                      <tr key={rec.id}>
                        <td className="name">
                          <span style={{ color: 'var(--ink-muted)', fontSize: 12 }}>{rec.type}</span>{' '}
                          {rec.target}
                        </td>
                        <td className="num" style={{ color: 'var(--ink-2)' }}>
                          {rec.quantity !== undefined
                            ? fmt.count(rec.quantity)
                            : rec.hourlyCommitment !== undefined
                              ? `${fmt.currency(rec.hourlyCommitment)}/h`
                              : '—'}
                        </td>
                        <td className="num">{fmt.currency(rec.monthlyOnDemandCost)}</td>
                        <td className="num">{fmt.currency(rec.monthlyCommitmentCost)}</td>
                        {/* `--delta-good` is the text-legible green. See app/changes/page.tsx. */}
                        <td className="num" style={{ fontWeight: 600, color: 'var(--delta-good)' }}>
                          {fmt.currency(rec.monthlySavings)}
                        </td>
                        <td className="num">{fmt.percent(rec.savingsRate, 0)}</td>
                      </tr>
                    ))}
                    <tr>
                      <td className="name" style={{ fontWeight: 600 }}>
                        {t.recommendations.total}
                      </td>
                      <td className="num" />
                      <td className="num" />
                      <td className="num" />
                      <td className="num" style={{ fontWeight: 600 }}>
                        {fmt.currency(recommendationTotal.monthlySavings)}
                      </td>
                      <td className="num" style={{ color: 'var(--ink-muted)' }}>
                        {t.recommendations.perYear(fmt.currency(recommendationTotal.annualSavings))}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* A commitment purchase is irreversible, and the party
                  recommending it is the party selling it. Both belong on screen. */}
              <p style={{ margin: '14px 0 0', fontSize: 12, color: 'var(--ink-muted)' }}>
                {t.recommendations.caveat}
              </p>
            </>
          )}
        </Card>
      </div>
    </>
  )
}

function CommitmentRow({
  commitment,
  today,
  stateLabel,
  paymentLabel,
  expiredLabel,
  formatCurrencyValue,
  formatDate,
  formatCount,
  daysLabel,
}: {
  commitment: Commitment
  today: string
  stateLabel: string
  paymentLabel: string
  expiredLabel: string
  formatCurrencyValue: (value: number) => string
  formatDate: (iso: string) => string
  formatCount: (value: number) => string
  daysLabel: (days: number) => string
}) {
  const remaining = daysUntil(commitment.endDate, today)
  const state = commitmentState(commitment, today)

  return (
    <tr>
      <td className="name">
        <span className="badge">
          <span
            className="badge-dot"
            style={{
              background:
                state === 'expiring'
                  ? STATUS_COLORS.critical
                  : state === 'expired'
                    ? STATUS_COLORS.serious
                    : STATUS_COLORS.good,
            }}
            aria-hidden
          />
          {stateLabel}
        </span>{' '}
        {commitment.type}
      </td>
      <td style={{ color: 'var(--ink-2)' }}>{commitment.scope}</td>
      <td className="num" style={{ color: 'var(--ink-muted)' }}>
        {commitment.quantity === undefined ? '—' : formatCount(commitment.quantity)}
      </td>
      <td style={{ color: 'var(--ink-2)' }}>{paymentLabel}</td>
      <td className="num" style={{ fontWeight: 600 }}>
        {formatCurrencyValue(commitment.monthlyCommitment)}
      </td>
      <td>{formatDate(commitment.endDate)}</td>
      <td className="num" style={{ color: remaining <= 30 ? 'var(--critical)' : 'var(--ink-muted)' }}>
        {remaining > 0 ? daysLabel(remaining) : expiredLabel}
      </td>
    </tr>
  )
}

/**
 * One sentence per gap code, held together by the compiler.
 *
 * The provider layer returns a code and never prose — it has no language, and
 * returning English put an untranslated paragraph in the middle of a Korean page
 * once already, on the one paragraph explaining why the numbers below it are
 * incomplete.
 */
function gapNotice(t: Dictionary): Record<CommitmentGap, string> {
  return {
    inventory: t.commitments.gapInventory,
    'reservation-utilization': t.commitments.gapReservationUtilization,
    unsupported: t.commitments.gapUnsupported,
  }
}
