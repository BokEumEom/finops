import {
  SHARED_COST_STRATEGIES,
  allocate,
  applyMapping,
  redistributeCommitmentWaste,
  summarizeLoss,
  type MatchKind,
  type SharedCostStrategy,
} from '@finops/core'
import { BarList } from '@/components/chart/BarList'
import { Card, PageHead } from '@/components/ui/Card'
import { FilterBar } from '@/components/ui/FilterBar'
import { StatTile } from '@/components/ui/StatTile'
import { costByAccount } from '@/lib/allocation-source'
import { buildColorScale } from '@/lib/colors'
import { readOrgMapping } from '@/lib/mapping-source'
import { getPageContext, type SearchParams } from '@/lib/page-data'
import { getSource } from '@/lib/source'

/**
 * What a charge can be attributed by.
 *
 * Three tag keys and the account it was billed to. The account is not a tag and
 * never was — `resolveEntity` has accepted an `account` rule since M7 shipped
 * and nothing passed one, so the mapping file could describe an ownership model
 * no screen could show. It is also the grouping most organizations allocate by
 * *first*, because it needs nobody to have tagged anything.
 */
const GROUPINGS = ['team', 'service', 'env', 'account'] as const

type Grouping = (typeof GROUPINGS)[number]

/** An account rule matches the id itself, so it carries no tag key. */
function matchFor(grouping: Grouping): MatchKind {
  return grouping === 'account' ? 'account' : 'tag'
}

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
  const groupLabels: Record<Grouping, string> = {
    team: t.allocation.tagTeam,
    service: t.allocation.tagService,
    env: t.allocation.tagEnv,
    account: t.allocation.tagAccount,
  }
  // Lowercase, for the sentences. `noun` and `label` are the same word in
  // Korean and different in English, which is exactly why they are two keys.
  const groupNouns: Record<Grouping, string> = {
    team: t.allocation.nounTeam,
    service: t.allocation.nounService,
    env: t.allocation.nounEnv,
    account: t.allocation.nounAccount,
  }

  const groupingParam = typeof params['tag'] === 'string' ? params['tag'] : undefined
  const grouping = (GROUPINGS as readonly string[]).includes(groupingParam ?? '')
    ? (groupingParam as Grouping)
    : 'team'
  const match = matchFor(grouping)
  const noun = groupNouns[grouping]

  const strategyParam = typeof params['split'] === 'string' ? params['split'] : undefined
  const strategy: SharedCostStrategy = isStrategy(strategyParam) ? strategyParam : 'unallocated'

  const source = getSource()
  const [rows, listRows, commitmentReport, mapping] = await Promise.all([
    match === 'account'
      ? costByAccount(source, range, metric)
      : source.queryCostsByTag(range, metric, grouping, 'monthly'),
    /**
     * The same grouping at list price, which is what makes the discount each
     * owner received measurable.
     *
     * Two more provider calls than this page used to make. They buy the one
     * question showback cannot otherwise answer — who should carry the
     * commitment nobody used — and each is caught on its own, so losing either
     * costs that card and nothing else on the screen.
     */
    (match === 'account'
      ? costByAccount(source, range, 'ListCost')
      : source.queryCostsByTag(range, 'ListCost', grouping, 'monthly')
    ).catch(() => null),
    source.commitments(range, 'monthly').catch(() => null),
    readOrgMapping(),
  ])

  /**
   * The mapping layer, when there is one.
   *
   * Without it this page groups on the raw tag value, which is what it always
   * did and which the caveat below still warns about. With it, a tag value
   * resolves to a stable entity as of the charge date — so a team that renamed
   * stays one row, and a reorg does not rewrite the months before it.
   */
  const mapped = mapping.ok
    ? applyMapping(rows, mapping.rules, { key: match === 'account' ? '' : grouping, match })
    : undefined

  const result = allocate(
    mapped?.inputs ?? rows.map((r) => ({ key: r.groupValue, cost: r.cost })),
    strategy,
  )

  const labelFor = (key: string): string => mapped?.entities.get(key)?.label ?? key

  /** Departments only exist once a mapping supplies them. */
  const byDepartment = new Map<string, number>()
  if (mapped) {
    for (const line of result.lines) {
      const department = mapped.entities.get(line.key)?.department
      if (department === undefined) continue
      byDepartment.set(department, (byDepartment.get(department) ?? 0) + line.totalCost)
    }
  }
  const departments = [...byDepartment.entries()].sort((a, b) => b[1] - a[1])

  const colorFor = buildColorScale(result.lines.map((l) => l.key))
  const unallocatedShare = result.total > 0 ? result.unallocated / result.total : 0

  /**
   * Commitment nobody used, charged to whoever the commitment paid for.
   *
   * Deliberately its own card and not a column in the breakdown. The pool is
   * already inside the total below — it is a charge with no usage, so it has no
   * tag and it sits in unallocated — and adding it to the table would either
   * double-count it or break the reconciliation the notice above promises. It
   * also rests on a proxy for benefit, and an allocation must not.
   *
   * The same grouping the rest of the page uses, so an owner's waste share is
   * beside the owner's spend and not beside a different name for them.
   */
  const listByKey = new Map<string, number>()
  if (listRows) {
    const mappedList = mapping.ok
      ? applyMapping(listRows, mapping.rules, { key: match === 'account' ? '' : grouping, match })
          .inputs
      : listRows.map((row) => ({ key: row.groupValue, cost: row.cost }))

    for (const line of mappedList) {
      if (line.key === null) continue
      listByKey.set(line.key, (listByKey.get(line.key) ?? 0) + line.cost)
    }
  }

  const waste =
    listRows && commitmentReport
      ? redistributeCommitmentWaste(
          summarizeLoss(commitmentReport.periods).unusedCommitment,
          result.lines.map((line) => ({
            key: line.key,
            // Direct cost, not total: a shared-cost strategy can push untagged
            // money onto an owner, and money that was never theirs did not earn
            // them a discount.
            benefit: (listByKey.get(line.key) ?? 0) - line.directCost,
          })),
        )
      : undefined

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
            value: grouping,
            options: GROUPINGS.map((key) => ({ value: key, label: groupLabels[key] })),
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
              {strategy !== 'unallocated'
                ? t.allocation.unallocatedSpread(result.lines.length)
                : mapped
                  ? // With a mapping, this bucket holds two different problems.
                    // "X% has no team tag" was true before and is not now.
                    t.allocation.unallocatedSplit(
                      fmt.currency(mapped.untaggedCost),
                      fmt.currency(mapped.unmappedCost),
                      noun,
                    )
                  : t.allocation.unallocatedNoTag(fmt.percent(unallocatedShare), noun)}
            </span>
          }
        />
        <StatTile
          label={t.allocation.owners}
          value={fmt.count(result.lines.length)}
          foot={<span>{t.allocation.ownersFoot(noun)}</span>}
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

      {/* The state of the mapping layer, on the screen it changes the meaning of.
          Without one, grouping is on the raw tag value and a rename rewrites
          history — a limitation worth naming here rather than only in a plan
          document nobody reads before trusting a number. */}
      {mapping.ok ? (
        <div className="notice" style={{ marginBottom: 16 }}>
          <span aria-hidden style={{ lineHeight: 1.4 }}>
            ◆
          </span>
          <p style={{ margin: 0 }}>
            <strong>{t.allocation.mappingActive}</strong>{' '}
            {t.allocation.mappingActiveBody(mapping.rules.length)}
          </p>
        </div>
      ) : (
        <div
          className="notice"
          style={{ marginBottom: 16, borderLeftColor: 'var(--warning)' }}
        >
          <span aria-hidden style={{ lineHeight: 1.4 }}>
            ◆
          </span>
          <p style={{ margin: 0 }}>
            <strong>
              {mapping.malformed
                ? t.allocation.mappingMalformed
                : match === 'account'
                  ? t.allocation.caveatAccountTitle
                  : t.allocation.caveatTitle(noun)}
            </strong>{' '}
            {/* An account id does not rename, so the rename warning is simply
                false when grouping by account. Repeating it anyway is how a
                caveat stops being read. */}
            {mapping.malformed
              ? mapping.reason
              : match === 'account'
                ? t.allocation.caveatAccountBody
                : t.allocation.caveatBody(noun)}
          </p>
        </div>
      )}

      {mapped && mapped.unmappedValues.length > 0 ? (
        <Card
          title={t.allocation.unmappedTitle}
          subtitle={t.allocation.unmappedSub(fmt.currency(mapped.unmappedCost), noun)}
        >
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">{t.allocation.colValue(noun)}</th>
                  <th scope="col" style={{ textAlign: 'right' }}>{t.common.total}</th>
                </tr>
              </thead>
              <tbody>
                {mapped.unmappedValues.map((entry) => (
                  <tr key={entry.value}>
                    <td className="name">{entry.value}</td>
                    <td className="num">{fmt.currency(entry.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {waste && waste.pool > 0 ? (
        <Card
          title={t.allocation.wasteTitle}
          subtitle={t.allocation.wasteSub(fmt.currency(waste.pool))}
        >
          {waste.shares.length === 0 ? (
            <p style={{ color: 'var(--ink-muted)', fontSize: 13, margin: 0 }}>
              {t.allocation.wasteUnattributed(fmt.currency(waste.unattributed))}
            </p>
          ) : (
            <>
              <BarList
                currency={currency}
                showShare={false}
                items={waste.shares.map((share) => ({
                  key: share.key,
                  label: labelFor(share.key),
                  value: share.amount,
                  color: colorFor(share.key),
                  note: fmt.percent(share.share, 0),
                }))}
                emptyMessage={t.common.noData}
              />
              <p style={{ fontSize: 12, color: 'var(--ink-muted)', margin: '16px 0 0' }}>
                {t.allocation.wasteBasis}
              </p>
            </>
          )}
        </Card>
      ) : null}

      {departments.length > 0 ? (
        <Card title={t.allocation.byDepartmentTitle} subtitle={t.allocation.byDepartmentSub}>
          <BarList
            currency={currency}
            showShare={false}
            items={departments.map(([department, cost]) => ({
              key: department,
              label: department,
              value: cost,
              color: colorFor(department),
              note: fmt.percent(result.total > 0 ? cost / result.total : 0, 0),
            }))}
            emptyMessage={t.allocation.emptyBar(noun)}
          />
        </Card>
      ) : null}

      <div className="grid grid-2">
        <Card
          title={t.allocation.byTagTitle(noun)}
          subtitle={t.allocation.byTagSub(metricLabel, range.start, range.end)}
        >
          <BarList
            currency={currency}
            showShare={false}
            items={result.lines.map((line) => ({
              key: line.key,
              label: labelFor(line.key),
              value: line.totalCost,
              color: colorFor(line.key),
              // Share of the true total, so it agrees with the table beside it —
              // a percentage computed over only the charted rows would not.
              note: fmt.percent(line.share, 0),
            }))}
            emptyMessage={t.allocation.emptyBar(noun)}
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
                      {labelFor(line.key)}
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
