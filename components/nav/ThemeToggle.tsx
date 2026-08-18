'use client'

import { useEffect, useState } from 'react'
import { useLocale } from '@/lib/i18n/client'

type Theme = 'light' | 'dark' | 'system'

const OPTIONS: readonly Theme[] = ['light', 'dark', 'system']

/**
 * Dark mode is a selected palette, not an inverted one — the series hues are
 * separately stepped for the dark surface and validated against it. This only
 * swaps which set is active.
 */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>('system')
  const { t } = useLocale()

  const labels: Record<Theme, string> = {
    light: t.nav.themeLight,
    dark: t.nav.themeDark,
    system: t.nav.themeAuto,
  }

  useEffect(() => {
    const stored = window.localStorage.getItem('finops-theme')
    if (stored === 'light' || stored === 'dark') setTheme(stored)
  }, [])

  function apply(next: Theme) {
    setTheme(next)
    if (next === 'system') {
      delete document.documentElement.dataset['theme']
      window.localStorage.removeItem('finops-theme')
    } else {
      document.documentElement.dataset['theme'] = next
      window.localStorage.setItem('finops-theme', next)
    }
  }

  return (
    <div style={{ padding: '18px 10px 0' }}>
      <p className="nav-group-label" style={{ padding: '0 0 7px' }}>
        {t.nav.appearance}
      </p>
      <div className="segmented" role="group" aria-label={t.nav.themeGroup}>
        {OPTIONS.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={theme === option}
            onClick={() => apply(option)}
            style={{ flex: 1, padding: '4px 6px', fontSize: 11.5 }}
          >
            {labels[option]}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * Applied before first paint. Reading localStorage in an effect would let the
 * light palette render for a frame first, which on a dark screen is a flash
 * bright enough to be genuinely unpleasant.
 */
export const THEME_INIT_SCRIPT = `try{var t=localStorage.getItem('finops-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`
