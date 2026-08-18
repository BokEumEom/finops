/**
 * Which languages this build speaks.
 *
 * Locale lives in a cookie rather than in the URL. A `/[locale]/…` segment is the
 * idiomatic App Router answer and is the right one for a marketing site that
 * needs per-language URLs to be indexed — this is an authenticated internal
 * dashboard where nothing is crawled, and where the cost of the URL approach is
 * restructuring every route and every link for a benefit nobody here collects.
 *
 * The trade-off worth naming: two people cannot share a link that forces a
 * language. Sharing a *view* still works, because the filters are in the URL and
 * the language is a property of the reader, not of the thing being read.
 */

export const LOCALES = {
  en: { id: 'en', bcp47: 'en-US', label: 'English', short: 'EN' },
  ko: { id: 'ko', bcp47: 'ko-KR', label: '한국어', short: 'KO' },
} as const

export type Locale = keyof typeof LOCALES

export const LOCALE_IDS = Object.keys(LOCALES) as readonly Locale[]

export const DEFAULT_LOCALE: Locale = 'en'

export const LOCALE_COOKIE = 'finops-locale'

/** A year: this is a preference, not a session. */
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365

export function isLocale(value: string | undefined): value is Locale {
  return value !== undefined && value in LOCALES
}

export function bcp47(locale: Locale): string {
  return LOCALES[locale].bcp47
}

const QUALITY_PATTERN = /^\s*q=([\d.]+)\s*$/

/**
 * Pick the best supported language from an `Accept-Language` header.
 *
 * Deliberately small: parse the tags, honour the quality weights, match on the
 * primary subtag so `ko-KR`, `ko-Kore-KR`, and bare `ko` all resolve. Anything
 * more nuanced than that is a dependency, and this has two languages.
 */
export function negotiateLocale(header: string | null | undefined): Locale | undefined {
  if (!header) return undefined

  const candidates = header
    .split(',')
    .map((part) => {
      const [tag = '', ...params] = part.trim().split(';')
      const quality = params.map((p) => p.match(QUALITY_PATTERN)?.[1]).find(Boolean)
      return { tag: tag.trim().toLowerCase(), quality: quality ? Number(quality) : 1 }
    })
    .filter((c) => c.tag && Number.isFinite(c.quality) && c.quality > 0)
    .sort((a, b) => b.quality - a.quality)

  for (const candidate of candidates) {
    const primary = candidate.tag.split('-')[0]
    if (isLocale(primary)) return primary
  }

  return undefined
}
