import { describe, expect, it } from 'vitest'
import { applyMapping, type CostSource, type MappingRule } from '@finops/core'
import type { FocusQuery, FocusResultSet } from '@finops/focus'
import { costByAccount } from './allocation-source'

/**
 * Only `queryCosts` is reached, and asserting that is half the point: adding a
 * grouping to this screen must not add a method every provider has to implement.
 */
function sourceReturning(result: FocusResultSet, seen: FocusQuery[] = []): CostSource {
  return {
    queryCosts: async (query: FocusQuery) => {
      seen.push(query)
      return result
    },
  } as unknown as CostSource
}

const range = { start: '2026-07-01', end: '2026-08-01' }

describe('costByAccount', () => {
  it('groups on the account id, which is the identifier a rule can be written against', async () => {
    const seen: FocusQuery[] = []
    await costByAccount(
      sourceReturning({ rows: [] } as unknown as FocusResultSet, seen),
      range,
      'EffectiveCost',
    )

    // Not `SubAccountName`. A name renames, and the entire argument of the
    // mapping layer is that grouping keys must survive being renamed.
    expect(seen[0]?.groupBy).toEqual(['SubAccountId'])
  })

  it('folds the result into the shape the tag path already produces', async () => {
    const rows = await costByAccount(
      sourceReturning({
        rows: [
          { period: '2026-07', groups: { SubAccountId: '200000000011' }, cost: 900 },
          { period: '2026-07', groups: { SubAccountId: '200000000012' }, cost: 100 },
        ],
      } as unknown as FocusResultSet),
      range,
      'EffectiveCost',
    )

    expect(rows).toEqual([
      { period: '2026-07', groupValue: '200000000011', cost: 900 },
      { period: '2026-07', groupValue: '200000000012', cost: 100 },
    ])
  })

  it('reads a charge with no account as unattributed rather than as an account named ""', async () => {
    const rows = await costByAccount(
      sourceReturning({
        rows: [{ period: '2026-07', groups: { SubAccountId: '' }, cost: 40 }],
      } as unknown as FocusResultSet),
      range,
      'EffectiveCost',
    )

    // `applyMapping` reads null as "no owner is written on this charge", which
    // is the truth. An empty-string key would become a row in the report and a
    // line in the unmapped backlog that nobody can act on.
    expect(rows[0]?.groupValue).toBeNull()
  })
})

const accountRules: readonly MappingRule[] = [
  {
    match: 'account',
    key: '',
    value: '200000000011',
    entity: 'delivery-platform',
    label: 'Delivery Platform',
    department: 'Platform',
  },
  {
    match: 'account',
    key: '',
    value: '200000000012',
    entity: 'delivery-platform',
    label: 'Delivery Platform',
    department: 'Platform',
  },
]

describe('account rules through applyMapping', () => {
  /**
   * The thing an account rule does that a tag cannot.
   *
   * Production and staging are one platform with two accounts. A report that
   * lists them separately is describing AWS rather than the organization, and
   * no amount of tagging fixes it — the accounts are the grouping.
   */
  it('consolidates several accounts into one owner', () => {
    const outcome = applyMapping(
      [
        { period: '2026-07', groupValue: '200000000011', cost: 900 },
        { period: '2026-07', groupValue: '200000000012', cost: 100 },
      ],
      accountRules,
      { key: '', match: 'account' },
    )

    expect(outcome.inputs).toEqual([
      { key: 'delivery-platform', cost: 900 },
      { key: 'delivery-platform', cost: 100 },
    ])
    expect(outcome.entities.get('delivery-platform')?.department).toBe('Platform')
  })

  it('leaves an account no rule covers in the unmapped backlog, by id', () => {
    const outcome = applyMapping(
      [{ period: '2026-07', groupValue: '200000000014', cost: 250 }],
      accountRules,
      { key: '', match: 'account' },
    )

    // The account every organization has and nobody owns. Naming it in the
    // backlog is the only way anybody goes and claims it.
    expect(outcome.unmappedCost).toBe(250)
    expect(outcome.unmappedValues).toEqual([{ value: '200000000014', cost: 250 }])
    expect(outcome.untaggedCost).toBe(0)
  })

  it('does not let a tag rule answer an account lookup', () => {
    // The same string can be a tag value and an account id. Matching across
    // kinds would attribute an account to whichever team happened to share its
    // name, and every figure would stay plausible.
    const outcome = applyMapping(
      [{ period: '2026-07', groupValue: 'platform', cost: 10 }],
      [
        {
          match: 'tag',
          key: 'team',
          value: 'platform',
          entity: 'platform',
          label: 'Platform Engineering',
        },
      ],
      { key: '', match: 'account' },
    )

    expect(outcome.unmappedCost).toBe(10)
  })
})
