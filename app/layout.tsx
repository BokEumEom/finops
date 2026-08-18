import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { Sidebar } from '@/components/nav/Sidebar'
import { THEME_INIT_SCRIPT } from '@/components/nav/ThemeToggle'
import { LocaleProvider } from '@/lib/i18n/client'
import { bcp47 } from '@/lib/i18n/locales'
import { getTranslation } from '@/lib/i18n/server'
import './globals.css'

export const metadata: Metadata = {
  title: 'FinOps Dashboard',
  description:
    'Open-source, provider-agnostic cloud cost visibility and allocation, built on the FOCUS specification.',
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { locale } = await getTranslation()

  return (
    // `lang` is not decoration: it selects the font stack and line-breaking rules
    // the browser applies, and Korean breaks badly under English rules.
    <html lang={bcp47(locale)} suppressHydrationWarning>
      <head>
        {/* A compile-time constant with no interpolation. It runs before first
            paint so the light palette never flashes on a dark screen. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <LocaleProvider locale={locale}>
          <div className="shell">
            <Sidebar />
            <main className="main">{children}</main>
          </div>
        </LocaleProvider>
      </body>
    </html>
  )
}
