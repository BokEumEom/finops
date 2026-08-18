import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { Sidebar } from '@/components/nav/Sidebar'
import { THEME_INIT_SCRIPT } from '@/components/nav/ThemeToggle'
import './globals.css'

export const metadata: Metadata = {
  title: 'FinOps Dashboard',
  description:
    'Open-source, provider-agnostic cloud cost visibility and allocation, built on the FOCUS specification.',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <div className="shell">
          <Sidebar />
          <main className="main">{children}</main>
        </div>
      </body>
    </html>
  )
}
