import { describe, expect, it } from 'vitest'
import { parseMappingRules } from './org-mapping'

const VALID = `match,key,value,entity,label,department,from,to
tag,team,payments,payments,Payments,Commerce,,2026-06-30
tag,team,billing,payments,Payments,Platform,2026-07-01,
account,,111122223333,platform,Platform Engineering,Platform,,
`

describe('parseMappingRules', () => {
  it('reads every rule', () => {
    expect(parseMappingRules(VALID)).toHaveLength(3)
  })

  it('carries the effective window through', () => {
    const [first] = parseMappingRules(VALID)

    expect(first?.to).toBe('2026-06-30')
    expect(first?.from).toBeUndefined()
  })

  it('keeps two tag values pointing at one entity', () => {
    const rules = parseMappingRules(VALID)

    expect(rules.filter((r) => r.entity === 'payments')).toHaveLength(2)
  })

  it('falls back to the entity id when no label is given', () => {
    const rules = parseMappingRules(`match,key,value,entity\ntag,team,search,search\n`)

    expect(rules[0]?.label).toBe('search')
  })

  it('accepts columns in any order', () => {
    const rules = parseMappingRules(`value,entity,match,key\npayments,payments,tag,team\n`)

    expect(rules[0]?.value).toBe('payments')
  })

  it('tolerates blank lines and padding', () => {
    const rules = parseMappingRules(`match,key,value,entity

  tag , team , payments , payments

`)

    expect(rules[0]?.entity).toBe('payments')
  })

  /**
   * The check the whole file turns on.
   *
   * Two rules covering the same tag value on the same day make resolution
   * order-dependent: whichever row happens to come first wins, and the report
   * changes when somebody sorts the file. There is no safe rule to prefer, so
   * this refuses and names both rows.
   */
  it('refuses two rules whose windows overlap for one value', () => {
    expect(() =>
      parseMappingRules(`match,key,value,entity,from,to
tag,team,payments,payments,,2026-07-15
tag,team,payments,billing,2026-07-01,
`),
    ).toThrow(/overlap/i)
  })

  it('names both rows in the overlap message', () => {
    expect(() =>
      parseMappingRules(`match,key,value,entity,from,to
tag,team,payments,payments,,2026-07-15
tag,team,payments,billing,2026-07-01,
`),
    ).toThrow(/row 2.*row 3|row 3.*row 2/s)
  })

  it('allows windows that merely touch without overlapping', () => {
    expect(() =>
      parseMappingRules(`match,key,value,entity,from,to
tag,team,payments,payments,,2026-06-30
tag,team,payments,payments,2026-07-01,
`),
    ).not.toThrow()
  })

  it('allows the same value under two different tag keys', () => {
    expect(() =>
      parseMappingRules(`match,key,value,entity
tag,team,shared,team-shared
tag,service,shared,service-shared
`),
    ).not.toThrow()
  })

  it('rejects a window that ends before it starts', () => {
    expect(() =>
      parseMappingRules(`match,key,value,entity,from,to
tag,team,payments,payments,2026-08-01,2026-07-01
`),
    ).toThrow(/row 2/)
  })

  it('requires a tag key on a tag rule, since the value alone is ambiguous', () => {
    expect(() =>
      parseMappingRules(`match,key,value,entity\ntag,,payments,payments\n`),
    ).toThrow(/row 2/)
  })

  it('does not require a key on an account rule', () => {
    expect(() =>
      parseMappingRules(`match,key,value,entity\naccount,,111122223333,platform\n`),
    ).not.toThrow()
  })

  it('rejects an unknown match kind rather than ignoring the row', () => {
    // This example used to be `resource`, which is now a supported kind. A test
    // whose subject quietly became valid is a test that stops testing.
    expect(() =>
      parseMappingRules(`match,key,value,entity\nsubscription,,sub-1,platform\n`),
    ).toThrow(/row 2/)
  })

  it('does not require a key on a resource rule', () => {
    expect(() =>
      parseMappingRules(`match,key,value,entity\nresource,,acme-delivery-*,delivery\n`),
    ).not.toThrow()
  })

  /**
   * `*` on its own claims every resource in the estate, including the ones the
   * author has never seen. A mapping that silently attributes everything to one
   * team is worse than no mapping, because it looks complete.
   */
  it('refuses a resource pattern with nothing literal in it', () => {
    expect(() => parseMappingRules(`match,key,value,entity\nresource,,*,delivery\n`)).toThrow(
      /claims every resource/,
    )
  })

  it('still refuses two identical resource patterns with overlapping windows', () => {
    // Different patterns that merely overlap are resolved by specificity in
    // `resolveEntity`; two of the *same* pattern are the ambiguity this check
    // has always existed to catch, and globs do not exempt them from it.
    expect(() =>
      parseMappingRules(
        `match,key,value,entity\nresource,,acme-*,delivery\nresource,,acme-*,platform\n`,
      ),
    ).toThrow(/overlapping rules/)
  })

  it('rejects a date that is not YYYY-MM-DD', () => {
    expect(() =>
      parseMappingRules(`match,key,value,entity,from\ntag,team,payments,payments,01/07/2026\n`),
    ).toThrow(/row 2/)
  })

  it('names the missing column when the header is wrong', () => {
    expect(() => parseMappingRules(`match,value\ntag,payments\n`)).toThrow(/entity/)
  })

  it('returns nothing for an empty file instead of throwing', () => {
    expect(parseMappingRules('')).toEqual([])
    expect(parseMappingRules('match,key,value,entity\n')).toEqual([])
  })
})
