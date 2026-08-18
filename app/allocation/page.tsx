import { SHARED_COST_STRATEGIES, allocate, type SharedCostStrategy } from '@finops/core'
import { BarList } from '@/components/chart/BarList'
import { Card, PageHead } from '@/components/ui/Card'
import { FilterBar } from '@/components/ui/FilterBar'
import { StatTile } from '@/components/ui/StatTile'
import { buildColorScale } from '@/lib/colors'
import { getPageContext, type SearchParams } from '@/lib/page-data'
import { getSource } from '@/lib/source'

const TAG_KEYS = ['team', 'service', 'env'] as const

function isStrategy(value: string | undefined): value is SharedCostStrategy {
  return SHARED_COST_STRATEGIES.some((s) => s.id === value)
}

/** Cost data is never baked into the build. See app/anomalies/page.tsx. */
export const dynamic = 'force-dynamic'

export default async function AllocationPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>
}) {
  const params = await searchParams
  const context = await getPageContext(params)
  const { range, metric, currency, t, fmt } = context
  const metricLabel = t.metrics[metric]

  // Strategy copy lives in the dictionary rather than in @finops/core: the core
  // owns the arithmetic, and a package that must not know what a screen is
  // certainly must not know what language one is rendered in.
  const strategyText: Record<SharedCostStrategy, { label: string; description: string }> = {
    unallocated: { label: t.allocation.strategyUnallocated, description: t.allocation.strategyUnallocatedDesc },
    proportional: { label: t.allocation.strategyProportional, description: t.allocation.strategyProportionalDesc },
    even: { label: t.allocation.strategyEven, description: t.allocation.strategyEvenDesc },
  }
  const tagLabels: Record<(typeof TAG_KEYS)[number], string> = {
    team: t.allocation.tagTeam,
    service: t.allocation.tagService,
    env: t.allocation.tagEnv,
  }

  const tagKeyParam = typeof params['tag'] === 'string' ? params['tag'] : undefined
  const tagKey = (TAG_KEYS as readonly string[]).includes(tagKeyParam ?? '')
    ? (tagKeyParam as (typeof TAG_KEYS)[number])
    : 'team'

  const strategyParam = typeof params['split'] === 'string' ? params['split'] : undefined
  const strategy: SharedCostStrategy = isStrategy(strategyParam) ? strategyParam : 'unallocated'

  const rows = await getSource().queryCostsByTag(range, metric, tagKey, 'monthly')
  const result = allocate(
    rows.map((r) => ({ key: r.groupValue, cost: r.cost })),
    strategy,
  )

  const colorFor = buildColorScale(result.lines.map((l) => l.key))
  const unallocatedShare = result.total > 0 ? result.unallocated / result.total : 0

  return (
    <>
      <PageHead
        title={t.allocation.title}
        description={t.allocation.description}
      />

      <FilterBar
        extra={[
          {
            param: 'tag',
            label: t.allocation.allocateBy,
            value: tagKey,
            options: TAG_KEYS.map((key) => ({ value: key, label: tagLabels[key] })),
          },
          {
            param: 'split',
            label: t.allocation.sharedCost,
            value: strategy,
            options: SHARED_COST_STRATEGIES.map((s) => ({
              value: s.id,
              label: strategyText[s.id].label,
            })),
          },
        ]}
      />

      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        <StatTile
          label={t.allocation.totalLabel(metricLabel)}
          value={fmt.currency(result.total)}
          foot={<span>{range.start} ~ {range.end}</span>}
        />
        <StatTile
          label={t.allocation.attributed}
          value={fmt.currency(result.total - result.unallocated)}
          foot={<span>{t.allocation.attributedFoot(fmt.percent(1 - unallocatedShare))}</span>}
        />
        <StatTile
          label={t.allocation.unallocated}
          value={fmt.currency(result.unallocated)}
          foot={
            <span>
              {strategy === 'unallocated'
                ? t.allocation.unallocatedNoTag(fmt.percent(unallocatedShare), tagKey)
                : t.allocation.unallocatedSpread(result.lines.length)}
            </span>
          }
        />
        <StatTile
          label={t.allocation.owners}
          value={fmt.count(result.lines.length)}
          foot={<span>{t.allocation.ownersFoot(tagKey)}</span>}
        />
      </div>

      <div className="notice" style={{ marginBottom: 16 }}>
        <span aria-hidden style={{ lineHeight: 1.4 }}>
          ◆
        </span>
        <p style={{ margin: 0 }}>
          <strong>{strategyText[strategy].label}.</strong> {strategyText[strategy].description}{' '}
          {t.allocation.reconcile(fmt.currency(result.total))}
        </p>
      </div>

      {/* Naming a known limitation on the screen it affects, rather than only in
          a plan document nobody reads before trusting a number. */}
      <div
        className="notice"
        style={{ marginBottom: 16, borderLeftColor: 'var(--warning)' }}
      >
        <span aria-hidden style={{ lineHeight: 1.4 }}>
          ◆
        </span>
        <p style={{ margin: 0 }}>
          <strong>{t.allocation.caveatTitle(tagKey)}</strong> {t.allocation.caveatBody(tagKey)}
        </p>
      </div>

      <div className="grid grid-2">
        <Card
          title={t.allocation.byTagTitle(tagKey)}
          subtitle={t.allocation.byTagSub(metricLabel, range.start, range.end)}
        >
          <BarList
            currency={currency}
            showShare={false}
            items={result.lines.map((line) => ({
              key: line.key,
              label: line.key,
              value: line.totalCost,
              color: colorFor(line.key),
              // Share of the true total, so it agrees with the table beside it —
              // a percentage computed over only the charted rows would not.
              note: fmt.percent(line.share, 0),
            }))}
            emptyMessage={t.allocation.emptyBar(tagKey)}
          />
        </Card>

        <Card title={t.allocation.breakdownTitle} subtitle={t.allocation.breakdownSub}>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">{t.allocation.colOwner}</th>
                  <th scope="col" style={{ textAlign: 'right' }}>{t.allocation.colDirect}</th>
                  <th scope="col" style={{ textAlign: 'right' }}>{t.allocation.colShared}</th>
                  <th scope="col" style={{ textAlign: 'right' }}>{t.common.total}</th>
                  <th scope="col" style={{ textAlign: 'right' }}>{t.common.share}</th>
                </tr>
              </thead>
              <tbody>
                {result.lines.map((line) => (
                  <tr key={line.key}>
                    <td className="name">
                      <span className="swatch" style={{ background: colorFor(line.key) }} aria-hidden />
                      {line.key}
                    </td>
                    <td className="num">{fmt.currency(line.directCost)}</td>
                    <td className="num" style={{ color: line.sharedCost > 0 ? undefined : 'var(--ink-muted)' }}>
                      {line.sharedCost > 0 ? fmt.currency(line.sharedCost) : '—'}
                    </td>
                    <td className="num" style={{ fontWeight: 600 }}>
                      {fmt.currency(line.totalCost)}
                    </td>
                    <td className="num">{fmt.percent(line.share)}</td>
                  </tr>
                ))}
                {result.unallocated > 0 ? (
                  <tr>
                    <td className="name" style={{ color: 'var(--ink-2)' }}>
                      <span
                        className="swatch"
                        style={{ background: 'var(--series-other)' }}
                        aria-hidden
                      />
                      {t.allocation.unallocated}
                    </td>
                    <td className="num">{fmt.currency(result.unallocated)}</td>
                    <td className="num" style={{ color: 'var(--ink-muted)' }}>—</td>
                    <td className="num" style={{ fontWeight: 600 }}>
                      {fmt.currency(result.unallocated)}
                    </td>
                    <td className="num">{fmt.percent(unallocatedShare)}</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  )
}
