import { NextResponse, type NextRequest } from 'next/server'

/**
 * An access gate that works on any hosting plan.
 *
 * This dashboard renders an organization's entire cloud bill. Vercel's own
 * Deployment Protection covers preview URLs on every plan, but the **production
 * domain stays publicly reachable on Hobby** — so a default deployment publishes
 * cloud spend to the internet, and nothing warns you.
 *
 * Basic auth is not the endgame; single sign-on with viewer/admin roles is, and
 * it is a prerequisite for ever shipping a settings screen (see ADR-0006). This
 * exists so the gap between "deployed" and "authenticated" is not measured in
 * milestones.
 *
 * Unset the variables and the gate disappears, which keeps local development and
 * the public demo deployment unchanged.
 */

const REALM = 'FinOps Dashboard'

/**
 * Compare without leaking length or position through timing.
 *
 * Written by hand rather than with `crypto.timingSafeEqual` so this runs
 * unchanged on the edge runtime, where the Node crypto module is not available.
 */
function secureEquals(a: string, b: string): boolean {
  const length = Math.max(a.length, b.length)
  let mismatch = a.length ^ b.length

  for (let i = 0; i < length; i += 1) {
    mismatch |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  }

  return mismatch === 0
}

function unauthorized(): NextResponse {
  return new NextResponse('Authentication required.', {
    status: 401,
    headers: {
      'WWW-Authenticate': `Basic realm="${REALM}", charset="UTF-8"`,
      // Billing figures must never sit in a shared cache.
      'Cache-Control': 'no-store',
    },
  })
}

export function middleware(request: NextRequest): NextResponse {
  const user = process.env['FINOPS_BASIC_AUTH_USER']
  const password = process.env['FINOPS_BASIC_AUTH_PASSWORD']

  // Not configured: no gate. Deliberate, so `bun run dev` and the seeded demo
  // need no credentials.
  if (!user || !password) return NextResponse.next()

  const header = request.headers.get('authorization')
  if (!header?.startsWith('Basic ')) return unauthorized()

  let decoded: string
  try {
    decoded = atob(header.slice(6))
  } catch {
    return unauthorized()
  }

  // Split on the first colon only: passwords may contain colons.
  const separator = decoded.indexOf(':')
  if (separator === -1) return unauthorized()

  // Both comparisons always run — short-circuiting on the username would leak
  // which half was wrong.
  const userOk = secureEquals(decoded.slice(0, separator), user)
  const passwordOk = secureEquals(decoded.slice(separator + 1), password)

  return userOk && passwordOk ? NextResponse.next() : unauthorized()
}

export const config = {
  /**
   * Everything except Next's own static assets and the liveness probe.
   *
   * `/api/mcp` is deliberately included: an MCP endpoint that answers cost
   * questions is the same disclosure as the dashboard, in a form that is easier
   * to script. Clients authenticate with an `Authorization: Basic` header.
   *
   * `/api/health` is excluded because ECS and Kubernetes probes cannot carry
   * credentials — which is exactly why that route returns nothing but a status.
   */
  matcher: ['/((?!_next/static|_next/image|api/health|favicon.ico|icons.svg).*)'],
}
