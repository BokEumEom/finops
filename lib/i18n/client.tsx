'use client'

import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { createFormatters, type Formatters } from '../format'
import { en, type Dictionary } from './dictionaries/en'
import { ko } from './dictionaries/ko'
import { DEFAULT_LOCALE, type Locale } from './locales'

const DICTIONARIES: Record<Locale, Dictionary> = { en, ko }

interface LocaleValue {
  readonly locale: Locale
  readonly t: Dictionary
}

const LocaleContext = createContext<LocaleValue>({
  locale: DEFAULT_LOCALE,
  t: en,
})

/**
 * Carries the server's locale decision into client components.
 *
 * Both dictionaries reach the browser bundle. That is a few kilobytes and it is
 * the right trade: the alternative is passing every resolved string down as a
 * prop through the chart components, which turns adding one label into editing
 * four files.
 *
 * The provider takes the locale id rather than the dictionary object so React
 * does not have to serialize the functions in it — they are not serializable,
 * and the lookup here is free.
 */
export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return (
    <LocaleContext.Provider value={{ locale, t: DICTIONARIES[locale] }}>
      {children}
    </LocaleContext.Provider>
  )
}

export function useLocale(): LocaleValue {
  return useContext(LocaleContext)
}

/**
 * Formatters bound to the reader's language, for client components.
 *
 * The chart components take `currency` as a prop already, so this is the whole
 * bridge: they call `fmt.compact(v)` instead of `formatCurrencyCompact(v, currency)`
 * and stop being able to render an axis in the wrong language.
 */
export function useFormatters(currency = 'USD'): Formatters {
  const { locale } = useLocale()
  return useMemo(() => createFormatters(locale, currency), [locale, currency])
}
