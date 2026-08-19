import { describe, expect, it } from 'vitest'
import { createFormatters } from '../format'
import { en } from './dictionaries/en'
import { ko } from './dictionaries/ko'
import { DEFAULT_LOCALE, LOCALE_IDS, isLocale, negotiateLocale } from './locales'

/**
 * The type system already guarantees the two dictionaries have the same keys —
 * `ko` is typed as `Dictionary`, so a missing one fails the build. These cover
 * what types cannot: that nothing is *empty*, that nothing was left in English,
 * and that the numbers actually change shape between languages.
 */

type Node = Record<string, unknown>

function walk(value: unknown, path: string[] = []): [string, unknown][] {
  if (value !== null && typeof value === 'object') {
    return Object.entries(value as Node).flatMap(([key, child]) => walk(child, [...path, key]))
  }
  return [[path.join('.'), value]]
}

describe('dictionaries', () => {
  const enEntries = walk(en)
  const koEntries = walk(ko)

  it('have identical key sets', () => {
    // Belt and braces: the type check enforces this, but only while `ko` keeps
    // its annotation. Someone "fixing a type error" by widening it would silently
    // remove the guarantee.
    expect(koEntries.map(([k]) => k).sort()).toEqual(enEntries.map(([k]) => k).sort())
  })

  it('leave nothing blank', () => {
    // `exposureAdvice.local` is intentionally empty — there is no advice to give
    // about a laptop, and the sentence reads fine without it.
    const allowedEmpty = new Set(['notices.exposureAdvice.local'])

    for (const [key, value] of koEntries) {
      if (typeof value === 'string' && !allowedEmpty.has(key)) {
        expect(value.trim(), `ko.${key} is empty`).not.toBe('')
      }
    }
  })

  it('translate every plain string rather than copying the English', () => {
    // Legitimately identical, verified exhaustively rather than guessed — a
    // wider allowlist would make this test pass for the wrong reason.
    //   nav.brand      a product name
    //   columns.SkuId  a spec term
    //   filtersExtra.topN  "Top N" is what Korean cost reports write, including
    //                      the reference this dashboard was built against
    //   unitEconomics.setupExample  literal CSV the operator copies. Translating
    //                      the header row would produce a file the parser rejects.
    const sharedByDesign = new Set([
      'nav.brand',
      'columns.SkuId',
      'filtersExtra.topN',
      'unitEconomics.setupExample',
    ])

    const untranslated = enEntries
      .filter(([key, value]) => typeof value === 'string' && !sharedByDesign.has(key))
      .filter(([key, value]) => {
        const korean = koEntries.find(([k]) => k === key)?.[1]
        return typeof korean === 'string' && korean !== '' && korean === value
      })
      .map(([key]) => key)

    expect(untranslated).toEqual([])
  })

  it('produce working sentences from the interpolating entries', () => {
    // A function that ignores its argument is a translation that dropped a
    // number out of a sentence — the compiler cannot see it, a reader would.
    expect(ko.overview.heroLabel('실질 비용')).toContain('실질 비용')
    expect(ko.overview.allocatableFoot('$1,234')).toContain('$1,234')
    expect(ko.notices.seedBody('2025-08-01', '2026-08-18', '111,162')).toContain('111,162')
    expect(ko.connections.apiSpendFoot(14, '$2')).toContain('14')

    // Rendered "vs the previous 30 30 days" — the count was interpolated by the
    // sentence and again by the unit it was handed. Caught by reading the page,
    // not by any type: both arguments were strings of the right shape.
    for (const dict of [en, ko]) {
      expect(dict.overview.versus(dict.common.days(30))).not.toMatch(/30\D+30/)
    }
  })
})

describe('locale negotiation', () => {
  it('honours quality weights and matches on the primary subtag', () => {
    expect(negotiateLocale('ko-KR,ko;q=0.9,en-US;q=0.8')).toBe('ko')
    expect(negotiateLocale('en-US,en;q=0.9')).toBe('en')
    expect(negotiateLocale('en;q=0.4,ko;q=0.9')).toBe('ko')
    expect(negotiateLocale('ko-Kore-KR')).toBe('ko')
  })

  it('falls through rather than guessing at an unsupported language', () => {
    expect(negotiateLocale('fr-FR,de;q=0.8')).toBeUndefined()
    expect(negotiateLocale('')).toBeUndefined()
    expect(negotiateLocale(null)).toBeUndefined()
  })

  it('ignores a language the client explicitly refuses', () => {
    // q=0 means "not acceptable". Treating it as a preference would serve
    // exactly the language the browser asked not to receive.
    expect(negotiateLocale('ko;q=0,en;q=0.5')).toBe('en')
  })

  it('recognises every configured locale', () => {
    for (const id of LOCALE_IDS) expect(isLocale(id)).toBe(true)
    expect(isLocale('fr')).toBe(false)
    expect(isLocale(undefined)).toBe(false)
    expect(LOCALE_IDS).toContain(DEFAULT_LOCALE)
  })
})

describe('formatters', () => {
  it('render the same currency symbol in both languages', () => {
    // Korean CLDR would write "US$7,141". Every figure here is one currency, so
    // the qualifier is noise — and it is not what Korean cost reports write.
    expect(createFormatters('en').currency(7141)).toBe('$7,141')
    expect(createFormatters('ko').currency(7141)).toBe('$7,141')
  })

  it('use each language’s own magnitudes for compact figures', () => {
    // English steps in thousands, Korean in 만 (10⁴). Forcing English
    // magnitudes onto a Korean axis is localization that only technically happened.
    expect(createFormatters('en').compact(37500)).toBe('$37.5K')
    expect(createFormatters('ko').compact(37500)).toBe('$3.8만')
  })

  it('keep cents on small amounts in both languages', () => {
    // The API spend meter read "$0" while it was charging. Regression guard.
    for (const locale of LOCALE_IDS) {
      expect(createFormatters(locale).currency(0.14)).toContain('0.14')
    }
  })

  it('localize dates without shifting the day', () => {
    expect(createFormatters('en').day('2026-07-14')).toBe('Jul 14')
    expect(createFormatters('ko').day('2026-07-14')).toBe('7월 14일')
    expect(createFormatters('ko').month('2026-07-14')).toBe('2026년 7월')
  })

  it('still kills negative zero', () => {
    expect(createFormatters('ko').currency(-0.001)).not.toContain('-')
  })
})
