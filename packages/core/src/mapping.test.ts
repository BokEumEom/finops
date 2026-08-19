import { describe, expect, it } from 'vitest'
import { applyMapping, resolveEntity, type MappingRule } from './mapping'

const rule = (over: Partial<MappingRule> = {}): MappingRule => ({
  match: 'tag',
  key: 'team',
  value: 'payments',
  entity: 'payments',
  label: 'Payments',
  ...over,
})

describe('resolveEntity', () => {
  it('resolves a tag value to its entity', () => {
    expect(resolveEntity([rule()], { key: 'team', value: 'payments', date: '2026-07-01' })?.entity).toBe(
      'payments',
    )
  })

  it('returns nothing for a value no rule covers', () => {
    expect(resolveEntity([rule()], { key: 'team', value: 'search', date: '2026-07-01' })).toBeUndefined()
  })

  it('does not match a rule written for a different tag key', () => {
    expect(
      resolveEntity([rule({ key: 'service' })], { key: 'team', value: 'payments', date: '2026-07-01' }),
    ).toBeUndefined()
  })

  /**
   * The rename case, and the reason this layer exists.
   *
   * A team that retags from `payments` to `billing` is one team. Grouping on the
   * raw tag value splits it into two rows that never rejoin, and no report can
   * tell that the second is the continuation of the first.
   */
  it('keeps one entity across a rename, so history stays continuous', () => {
    const rules = [
      rule({ value: 'payments', to: '2026-06-30' }),
      rule({ value: 'billing', from: '2026-07-01' }),
    ]

    expect(resolveEntity(rules, { key: 'team', value: 'payments', date: '2026-03-01' })?.entity).toBe(
      'payments',
    )
    expect(resolveEntity(rules, { key: 'team', value: 'billing', date: '2026-08-01' })?.entity).toBe(
      'payments',
    )
  })

  /**
   * The reorg case.
   *
   * Editing today's org chart must not change last quarter's report. The
   * department is resolved as of the charge date, not as of now, so re-running
   * a Q1 report after a July reorg still reconciles to the Q1 org chart.
   */
  it('resolves the department as of the charge date, not as of today', () => {
    const rules = [
      rule({ department: 'Commerce', to: '2026-06-30' }),
      rule({ department: 'Platform', from: '2026-07-01' }),
    ]

    expect(
      resolveEntity(rules, { key: 'team', value: 'payments', date: '2026-03-01' })?.department,
    ).toBe('Commerce')
    expect(
      resolveEntity(rules, { key: 'team', value: 'payments', date: '2026-08-01' })?.department,
    ).toBe('Platform')
  })

  it('treats an open-ended rule as covering everything before and after', () => {
    const open = rule()
    expect(resolveEntity([open], { key: 'team', value: 'payments', date: '2020-01-01' })).toBeDefined()
    expect(resolveEntity([open], { key: 'team', value: 'payments', date: '2099-01-01' })).toBeDefined()
  })

  it('includes both endpoints, because a window written to a day means that day', () => {
    const bounded = [rule({ from: '2026-07-01', to: '2026-07-31' })]

    expect(resolveEntity(bounded, { key: 'team', value: 'payments', date: '2026-07-01' })).toBeDefined()
    expect(resolveEntity(bounded, { key: 'team', value: 'payments', date: '2026-07-31' })).toBeDefined()
    expect(resolveEntity(bounded, { key: 'team', value: 'payments', date: '2026-08-01' })).toBeUndefined()
  })

  it('matches an account rule regardless of tag key', () => {
    const rules = [rule({ match: 'account', key: '', value: '111122223333', entity: 'platform' })]

    expect(
      resolveEntity(rules, { match: 'account', value: '111122223333', date: '2026-07-01' })?.entity,
    ).toBe('platform')
  })
})

describe('applyMapping', () => {
  const rules = [
    rule({ value: 'payments', entity: 'payments', label: 'Payments', department: 'Commerce' }),
    rule({ value: 'search', entity: 'search', label: 'Search', department: 'Platform' }),
  ]

  const rows = [
    { period: '2026-07', groupValue: 'payments', cost: 100 },
    { period: '2026-07', groupValue: 'search', cost: 60 },
    { period: '2026-07', groupValue: 'ghost', cost: 30 },
    { period: '2026-07', groupValue: null, cost: 10 },
  ]

  it('rewrites the grouping key to the entity', () => {
    const out = applyMapping(rows, rules, { key: 'team' })

    expect(out.inputs.filter((i) => i.key === 'payments')).toHaveLength(1)
    expect(out.entities.get('payments')?.label).toBe('Payments')
  })

  /**
   * Two different problems that look identical if they share a bucket.
   *
   * A charge with no `team` tag needs someone to tag the resource. A charge
   * tagged `ghost` that no rule covers needs someone to update the org chart.
   * Merging them into one "unallocated" figure hides which of the two fixes the
   * number is asking for.
   */
  it('separates a mapping gap from a tagging gap', () => {
    const out = applyMapping(rows, rules, { key: 'team' })

    expect(out.unmappedCost).toBe(30)
    expect(out.untaggedCost).toBe(10)
  })

  it('names the values that matched nothing, because that list is the work', () => {
    const out = applyMapping(rows, rules, { key: 'team' })

    expect(out.unmappedValues).toEqual([{ value: 'ghost', cost: 30 }])
  })

  it('ranks unmapped values by cost, so the expensive gap is fixed first', () => {
    const out = applyMapping(
      [
        { period: '2026-07', groupValue: 'small', cost: 5 },
        { period: '2026-07', groupValue: 'big', cost: 900 },
      ],
      rules,
      { key: 'team' },
    )

    expect(out.unmappedValues.map((v) => v.value)).toEqual(['big', 'small'])
  })

  /** The invariant allocate() holds, held one layer earlier. */
  it('conserves the total', () => {
    const out = applyMapping(rows, rules, { key: 'team' })
    const total = out.inputs.reduce((sum, i) => sum + i.cost, 0)

    expect(total).toBe(200)
  })

  it('sums two tag values that map to one entity into one line', () => {
    const merged = applyMapping(
      [
        { period: '2026-03', groupValue: 'payments', cost: 40 },
        { period: '2026-08', groupValue: 'billing', cost: 60 },
      ],
      [
        rule({ value: 'payments', to: '2026-06-30' }),
        rule({ value: 'billing', from: '2026-07-01' }),
      ],
      { key: 'team' },
    )

    const payments = merged.inputs.filter((i) => i.key === 'payments')
    expect(payments.reduce((s, i) => s + i.cost, 0)).toBe(100)
  })

  /**
   * At monthly grain a period cannot be split, so a mid-month effective date
   * lands on the period that contains its start. Stated and tested rather than
   * left to be discovered: the alternative is a silent off-by-one-month.
   */
  it('resolves a monthly period by its first day', () => {
    const out = applyMapping(
      [{ period: '2026-07', groupValue: 'payments', cost: 100 }],
      [
        rule({ department: 'Commerce', to: '2026-07-14' }),
        rule({ department: 'Platform', from: '2026-07-15' }),
      ],
      { key: 'team' },
    )

    expect(out.entities.get('payments')?.department).toBe('Commerce')
  })

  it('shows the most recent label when one entity was renamed inside the range', () => {
    const out = applyMapping(
      [
        { period: '2026-03', groupValue: 'payments', cost: 40 },
        { period: '2026-08', groupValue: 'billing', cost: 60 },
      ],
      [
        rule({ value: 'payments', label: 'Payments', to: '2026-06-30' }),
        rule({ value: 'billing', label: 'Billing', from: '2026-07-01' }),
      ],
      { key: 'team' },
    )

    expect(out.entities.get('payments')?.label).toBe('Billing')
  })

  it('passes everything through unchanged when there are no rules at all', () => {
    const out = applyMapping(rows, [], { key: 'team' })

    expect(out.unmappedCost).toBe(190)
    expect(out.untaggedCost).toBe(10)
    expect(out.entities.size).toBe(0)
  })
})
