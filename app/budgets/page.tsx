import { Meter } from '@/components/chart/Meter'
import { Card, PageHead } from '@/components/ui/Card'
import { StatTile } from '@/components/ui/StatTile'
import { STATUS_COLORS, utilizationStatus } from '@/lib/colors'
import { formatCurrency, formatMonth, formatPercent } from '@/lib/format'
import { getSource } from '@/lib/source'

/** Cost data is never baked into the build. See app/anomalies/page.tsx. */
export const dynamic = 'force-dynamic'

export default async function BudgetsPage() {
  const store = getSource()
  const [budgets, meta] = await Promise.all([store.listBudgets(), store.getMeta()])

  const breaching = budgets.filter((b) => b.forecast > b.monthlyLimit)
  const overAlready = budgets.filter((b) => b.actual > b.monthlyLimit)
  const currency = meta.currency

  return (
    <>
      <PageHead
        title="Budgets"
        description={`Month-to-date actuals against plan for ${formatMonth(meta.endDate)}, with a straight-line projection to month end. The projection is deliberately naive — a run-rate is something a finance partner can argue with, which is worth more than an accurate model nobody can interrogate.`}
      />

      <div className="grid grid-4" style={{ margin: '20px 0 16px' }}>
        <StatTile label="Budgets tracked" value={String(budgets.length)} />
        <StatTile
          label="Already over"
          value={String(overAlready.length)}
          foot={<span>actual exceeds the limit</span>}
        />
        <StatTile
          label="Forecast to breach"
          value={String(breaching.length)}
          foot={<span>on current run rate</span>}
        />
        <StatTile
          label="Total planned"
          value={formatCurrency(
            budgets.reduce((sum, b) => sum + b.monthlyLimit, 0),
            currency,
          )}
          foot={<span>across all scopes</span>}
        />
      </div>

      {budgets.length === 0 ? (
        <div className="empty">
          <h3>No budgets defined</h3>
          <p>Budgets arrive with a provider connection, or can be authored here once M4 lands.</p>
        </div>
      ) : (
        <div className="grid grid-2">
          {budgets.map((budget) => {
            const ratio = budget.monthlyLimit > 0 ? budget.actual / budget.monthlyLimit : 0
            const forecastRatio =
              budget.monthlyLimit > 0 ? budget.forecast / budget.monthlyLimit : 0
            const status = utilizationStatus(forecastRatio)

            return (
              <Card key={budget.id}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'baseline',
                    gap: 12,
                    marginBottom: 12,
                  }}
                >
                  <div>
                    <h2 className="card-title">{budget.name}</h2>
                    <p className="card-sub">
                      {budget.scope === 'team' ? 'Team' : 'Account'} · {budget.scopeValue}
                    </p>
                  </div>
                  <span className="badge">
                    <span
                      className="badge-dot"
                      style={{ background: STATUS_COLORS[status] }}
                      aria-hidden
                    />
                    {formatPercent(forecastRatio, 0)} of plan forecast
                  </span>
                </div>

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'baseline',
                    marginBottom: 9,
                  }}
                >
                  <span style={{ fontSize: 21, fontWeight: 640, letterSpacing: '-0.02em' }}>
                    {formatCurrency(budget.actual, currency)}
                  </span>
                  <span style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                    of {formatCurrency(budget.monthlyLimit, currency)}
                  </span>
                </div>

                <Meter
                  ratio={ratio}
                  status={status}
                  label={`${budget.name} utilization`}
                  statusLabel={
                    budget.actual > budget.monthlyLimit
                      ? 'Over budget already'
                      : budget.forecast > budget.monthlyLimit
                        ? `Forecast ${formatCurrency(budget.forecast - budget.monthlyLimit, currency)} over`
                        : `Forecast ${formatCurrency(budget.monthlyLimit - budget.forecast, currency)} under`
                  }
                />
              </Card>
            )
          })}
        </div>
      )}
    </>
  )
}
