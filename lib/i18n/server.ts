import 'server-only'
import { cookies, headers } from 'next/headers'
import { en, type Dictionary } from './dictionaries/en'
import { ko } from './dictionaries/ko'
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, negotiateLocale, type Locale } from './locales'

const DICTIONARIES: Record<Locale, Dictionary> = { en, ko }

export function getDictionary(locale: Locale): Dictionary {
  return DICTIONARIES[locale]
}

/**
 * Which language to render in.
 *
 * Explicit choice first, browser preference second, English last. The cookie
 * wins over `Accept-Language` permanently — someone who has picked a language
 * has said something more specific than their browser did, and having that
 * choice quietly overridden on a different machine is the failure mode people
 * actually complain about.
 *
 * Safe on every page here because they are all `force-dynamic`; reading a cookie
 * in a statically rendered route would be a build error, not a subtle bug.
 */
export async function resolveLocale(): Promise<Locale> {
  const store = await cookies()
  const chosen = store.get(LOCALE_COOKIE)?.value
  if (isLocale(chosen)) return chosen

  const headerList = await headers()
  return negotiateLocale(headerList.get('accept-language')) ?? DEFAULT_LOCALE
}

export interface Translation {
  readonly locale: Locale
  readonly t: Dictionary
}

export async function getTranslation(): Promise<Translation> {
  const locale = await resolveLocale()
  return { locale, t: getDictionary(locale) }
}
