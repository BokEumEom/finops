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
  type PurchaseRecommendation,
  type PaymentOption,
} from '@finops/core'
import { Legend } from '@/components/chart/Legend'
import { RatioChart, RatioTableView } from '@/components/chart/RatioChart'
import { StackedColumns } from '@/components/chart/StackedColumns'
import { Card, PageHead } from '@/components/ui/Card'
import { FilterBar } from '@/components/ui/FilterBar'
import { QuickPicks } from '@/components/ui/QuickPicks'
import { StatTile } from '@/components/ui/StatTile'
import { STATUS_COLORS } from '@/lib/colors'
import { getPageContext, type SearchParams } from '@/lib/page-data'
import { getSource } from '@/lib/source'
import { quickPicks } from '@/lib/ranges'

/** Cost data is never baked into the build. See app/anomalies/page.tsx. */
export const dynamic = 'force-dynamic'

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
  const context = await getPageContext(await searchParams)
  const { range, grain, meta, rangeId, t, fmt } = context

  const report = await getSource().commitments(range, grain)
  const today = meta.endDate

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

      <QuickPicks options={quickPicks(meta)} active={rangeId} />

      <FilterBar
        showMetric={false}
        years={quickPicks(meta).filter((id) => id.startsWith('y'))}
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
          <p style={{ margin: 0 }}>
            {report.unavailable === 'inventory'
              ? t.commitments.gapInventory
              : t.commitments.gapReservationUtilization}
          </p>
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
        Coverage and utilization share one percentage axis. That is the whole
        point of putting them together — two ratios of the same kind, directly
        comparable, and never a second y-axis.
      */}
      <div className="grid" style={{ marginBottom: 16 }}>
        <Card title={t.commitments.coverageTitle} subtitle={t.commitments.coverageSub}>
          <RatioChart periods={periods} series={ratioSeries} grain={grain} />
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
                        <td className="num" style={{ fontWeight: 600, color: 'var(--good)' }}>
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
