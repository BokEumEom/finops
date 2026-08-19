import { NextResponse, type NextRequest } from 'next/server'
import { readOidcConfig } from '@/lib/auth/config'
import { SESSION_COOKIE, verifySession } from '@/lib/auth/session'

/**
 * The access gate.
 *
 * Two paths, and which one is active is derived from the environment rather than
 * declared separately — the same principle as `lib/exposure.ts`, and for the same
 * reason: a declaration can disagree with the code, and the disagreement is only
 * discovered by whoever finds the dashboard.
 *
 * **OIDC** when the four `FINOPS_OIDC_*`/`FINOPS_SESSION_SECRET` variables are
 * set. Humans sign in against the organization's IdP and carry a signed session
 * cookie; if the Basic credentials are *also* set they keep working as a machine
 * path, which is what an MCP client or the digest scheduler uses since neither
 * can complete a browser redirect.
 *
 * **Basic auth** when only those variables are set. Not the endgame, but the
 * distance between "deployed" and "authenticated" should not be a milestone.
 *
 * **Neither** leaves the gate open, which keeps `bun run dev` and the seeded
 * public demo working. That case is what `lib/exposure.ts` warns about on screen
 * when the data is live.
 *
 * This file runs on the edge runtime. Everything it imports has to as well,
 * which is why the session is `jose` and the comparison below is hand-written.
 */

const REALM = 'FinOps Dashboard'

/** Reachable unauthenticated, because they are how one becomes authenticated. */
const PUBLIC_PREFIXES = ['/api/auth/']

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

function noStore(response: NextResponse): NextResponse {
  // Billing figures must never sit in a shared cache.
  response.headers.set('Cache-Control', 'no-store')
  return response
}

function unauthorized(challenge: boolean): NextResponse {
  const response = new NextResponse('Authentication required.', {
    status: 401,
    ...(challenge
      ? { headers: { 'WWW-Authenticate': `Basic realm="${REALM}", charset="UTF-8"` } }
      : {}),
  })
  return noStore(response)
}

/**
 * Refuse to serve anything.
 *
 * Reached only when OIDC is *partly* configured. Treating that as "no OIDC" and
 * falling through would publish the bill because of a typo, so it fails closed
 * and says which variable is missing — that reason names variables, never their
 * values (`lib/auth/config.ts` is careful about this, because it ends up here).
 */
function misconfigured(reason: string): NextResponse {
  return noStore(new NextResponse(`Authentication is misconfigured.\n\n${reason}\n`, { status: 503 }))
}

function isBasicAuthorized(request: NextRequest, user: string, password: string): boolean {
  const header = request.headers.get('authorization')
  if (!header?.startsWith('Basic ')) return false

  let decoded: string
  try {
    decoded = atob(header.slice(6))
  } catch {
    return false
  }

  // Split on the first colon only: passwords may contain colons.
  const separator = decoded.indexOf(':')
  if (separator === -1) return false

  // Both comparisons always run — short-circuiting on the username would leak
  // which half was wrong.
  const userOk = secureEquals(decoded.slice(0, separator), user)
  const passwordOk = secureEquals(decoded.slice(separator + 1), password)
  return userOk && passwordOk
}

export async function middleware(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl

  if (PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return NextResponse.next()
  }

  const basicUser = process.env['FINOPS_BASIC_AUTH_USER']
  const basicPassword = process.env['FINOPS_BASIC_AUTH_PASSWORD']
  const hasBasic = Boolean(basicUser && basicPassword)

  const oidc = readOidcConfig()

  if (oidc.status === 'invalid') return misconfigured(oidc.reason)

  if (oidc.status === 'configured') {
    const principal = await verifySession(
      request.cookies.get(SESSION_COOKIE)?.value,
      oidc.config.sessionSecret,
    )
    if (principal) return NextResponse.next()

    // The machine path. Only consulted when the operator configured it, and it
    // is the reason an MCP client and the digest scheduler still work under SSO.
    if (hasBasic && isBasicAuthorized(request, basicUser as string, basicPassword as string)) {
      return NextResponse.next()
    }

    // A redirect to an HTML login page is not an answer a script can act on, so
    // API callers get a status they can branch on instead. The Basic challenge
    // is only offered when a Basic credential would actually be accepted.
    if (pathname.startsWith('/api/')) return unauthorized(hasBasic)

    const login = new URL('/api/auth/login', request.url)
    login.searchParams.set('next', `${pathname}${search}`)
    return noStore(NextResponse.redirect(login))
  }

  // Not configured: no gate. Deliberate, so `bun run dev` and the seeded demo
  // need no credentials.
  if (!hasBasic) return NextResponse.next()

  return isBasicAuthorized(request, basicUser as string, basicPassword as string)
    ? NextResponse.next()
    : unauthorized(true)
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
