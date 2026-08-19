'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import type { Principal } from '@/lib/auth/principal'
import { useLocale } from '@/lib/i18n/client'
import type { Dictionary } from '@/lib/i18n/dictionaries/en'
import { AccountMenu } from './AccountMenu'
import { LocaleToggle } from './LocaleToggle'
import { ThemeToggle } from './ThemeToggle'

interface NavItem {
  readonly href: string
  /** Key into `t.nav`, resolved at render so the label follows the language. */
  readonly label: keyof Dictionary['nav']
  readonly icon: ReactNode
}

const icon = (path: ReactNode) => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    {path}
  </svg>
)

const ANALYSE: readonly NavItem[] = [
  {
    href: '/',
    label: 'overview',
    icon: icon(
      <>
        <path d="M2 12.5V7l6-4.5L14 7v5.5" />
        <path d="M2 12.5h12" />
      </>,
    ),
  },
  {
    href: '/explorer',
    label: 'explorer',
    icon: icon(
      <>
        <path d="M2 13V3" />
        <path d="M2 13h12" />
        <path d="M5 10.5V7" />
        <path d="M8.5 10.5V4.5" />
        <path d="M12 10.5V8" />
      </>,
    ),
  },
  {
    href: '/changes',
    label: 'changes',
    icon: icon(
      <>
        <path d="M2 11.5l3.5-4 3 2.5L14 4.5" />
        <path d="M10.5 4.5H14v3.5" />
        <path d="M2 13.5h12" />
      </>,
    ),
  },
  {
    href: '/allocation',
    label: 'allocation',
    icon: icon(
      <>
        <rect x="2" y="2.5" width="5" height="5" rx="1" />
        <rect x="9" y="2.5" width="5" height="5" rx="1" />
        <rect x="2" y="9" width="12" height="4.5" rx="1" />
      </>,
    ),
  },
  {
    href: '/unit-economics',
    label: 'unitEconomics',
    icon: icon(
      <>
        <path d="M2 13.5h12" />
        <path d="M3.5 11V6" />
        <path d="M7 11V3.5" />
        <path d="M10.5 11V8" />
        <path d="M2 2.5l3 1.5" />
      </>,
    ),
  },
]

const GOVERN: readonly NavItem[] = [
  {
    href: '/coverage',
    label: 'coverage',
    icon: icon(
      <>
        <path d="M8.5 2H13v4.5L7 12.5 2 7.5z" />
        <circle cx="10.75" cy="4.75" r="0.75" fill="currentColor" stroke="none" />
      </>,
    ),
  },
  {
    href: '/budgets',
    label: 'budgets',
    icon: icon(
      <>
        <rect x="2" y="4" width="12" height="9" rx="1.5" />
        <path d="M2 7h12" />
        <path d="M11 10.5h1.5" />
      </>,
    ),
  },
  {
    href: '/commitments',
    label: 'commitments',
    icon: icon(
      <>
        <path d="M2.5 3.5h11v9h-11z" />
        <path d="M2.5 6.5h11" />
        <path d="M5.5 3.5v-1.5" />
        <path d="M10.5 3.5v-1.5" />
        <path d="M8 9.5h2.5" />
      </>,
    ),
  },
  {
    href: '/optimization',
    label: 'optimization',
    icon: icon(
      <>
        <path d="M8 1.8v3" />
        <path d="M8 11.2v3" />
        <circle cx="8" cy="8" r="3.2" />
        <path d="M1.8 8h3" />
        <path d="M11.2 8h3" />
      </>,
    ),
  },
  {
    href: '/anomalies',
    label: 'anomalies',
    icon: icon(
      <>
        <path d="M2 10.5l3.5-4 3 3L14 4" />
        <path d="M11 4h3v3" />
      </>,
    ),
  },
]

const CONFIGURE: readonly NavItem[] = [
  {
    href: '/connections',
    label: 'connections',
    icon: icon(
      <>
        <path d="M6.5 9.5L4.75 11.25a2.475 2.475 0 01-3.5-3.5L3 6" />
        <path d="M9.5 6.5l1.75-1.75a2.475 2.475 0 013.5 3.5L13 10" />
        <path d="M6 10L10 6" />
      </>,
    ),
  },
]

function NavSection({ label, items }: { label: string; items: readonly NavItem[] }) {
  const pathname = usePathname()
  const { t } = useLocale()

  return (
    <>
      <p className="nav-group-label">{label}</p>
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className="nav-link"
          aria-current={pathname === item.href ? 'page' : undefined}
        >
          {item.icon}
          {t.nav[item.label]}
        </Link>
      ))}
    </>
  )
}

export function Sidebar({
  principal = null,
  authEnabled = false,
}: {
  /** Resolved on the server. Null when nobody is signed in, or when there is no sign-in. */
  readonly principal?: Principal | null
  readonly authEnabled?: boolean
}) {
  const { t } = useLocale()

  return (
    <nav className="sidebar" aria-label={t.nav.main}>
      <div className="brand">
        <span className="brand-mark">{t.nav.brand}</span>
        <span className="brand-tag">FOCUS 1.2</span>
      </div>
      <NavSection label={t.nav.analyse} items={ANALYSE} />
      <NavSection label={t.nav.govern} items={GOVERN} />
      <NavSection label={t.nav.configure} items={CONFIGURE} />
      <ThemeToggle />
      <LocaleToggle />
      <AccountMenu principal={principal} enabled={authEnabled} />
    </nav>
  )
}
