import { Meter } from '@/components/chart/Meter'
import { Card, PageHead } from '@/components/ui/Card'
import { StatTile } from '@/components/ui/StatTile'
import { STATUS_COLORS, utilizationStatus } from '@/lib/colors'
import { getTranslation } from '@/lib/i18n/server'
import { createFormatters } from '@/lib/format'
import { getSource, getSourceMeta } from '@/lib/source'

/** Cost data is never baked into the build. See app/anomalies/page.tsx. */
export const dynamic = 'force-dynamic'

export default async function BudgetsPage() {
  const store = getSource()
  const [budgets, meta, { locale, t }] = await Promise.all([
    store.listBudgets(),
    getSourceMeta(),
    getTranslation(),
  ])

  const breaching = budgets.filter((b) => b.forecast > b.monthlyLimit)
  const overAlready = budgets.filter((b) => b.actual > b.monthlyLimit)
  const fmt = createFormatters(locale, meta.currency)

  return (
    <>
      <PageHead
        title={t.budgets.title}
        description={t.budgets.description(fmt.month(meta.endDate))}
      />

      <div className="grid grid-4" style={{ margin: '20px 0 16px' }}>
        <StatTile label={t.budgets.tracked} value={fmt.count(budgets.length)} />
        <StatTile
          label={t.budgets.alreadyOver}
          value={fmt.count(overAlready.length)}
          foot={<span>{t.budgets.alreadyOverFoot}</span>}
        />
        <StatTile
          label={t.budgets.forecastBreach}
          value={fmt.count(breaching.length)}
          foot={<span>{t.budgets.forecastBreachFoot}</span>}
        />
        <StatTile
          label={t.budgets.totalPlanned}
          value={fmt.currency(budgets.reduce((sum, b) => sum + b.monthlyLimit, 0))}
          foot={<span>{t.budgets.totalPlannedFoot}</span>}
        />
      </div>

      {budgets.length === 0 ? (
        <div className="empty">
          <h3>{t.budgets.emptyTitle}</h3>
          <p>{t.budgets.emptyBody}</p>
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
                      {budget.scope === 'team' ? t.budgets.scopeTeam : t.budgets.scopeAccount} ·{' '}
                      {budget.scopeValue}
                    </p>
                  </div>
                  <span className="badge">
                    <span
                      className="badge-dot"
                      style={{ background: STATUS_COLORS[status] }}
                      aria-hidden
                    />
                    {t.budgets.ofPlanForecast(fmt.percent(forecastRatio, 0))}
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
                    {fmt.currency(budget.actual)}
                  </span>
                  <span style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                    {t.budgets.ofLimit(fmt.currency(budget.monthlyLimit))}
                  </span>
                </div>

                <Meter
                  ratio={ratio}
                  status={status}
                  label={t.budgets.meterLabel(budget.name)}
                  statusLabel={
                    budget.actual > budget.monthlyLimit
                      ? t.budgets.overAlready
                      : budget.forecast > budget.monthlyLimit
                        ? t.budgets.forecastOver(fmt.currency(budget.forecast - budget.monthlyLimit))
                        : t.budgets.forecastUnder(fmt.currency(budget.monthlyLimit - budget.forecast))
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
