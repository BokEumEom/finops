/**
 * The URL a browser actually used to reach this deployment.
 *
 * Needed because `redirect_uri` has to match what is registered at the IdP
 * exactly, and the request URL a Next.js handler sees is the *internal* one — on
 * ECS behind an ALB, or on Vercel, that is not the address the user typed.
 * Getting it wrong produces `redirect_uri_mismatch`, which is the single most
 * common way an OIDC setup fails.
 *
 * `FINOPS_PUBLIC_URL` wins when set, and setting it is the recommendation. The
 * forwarded headers below are a convenience for the common single-proxy case,
 * and they are attacker-controlled: anything that can reach the app directly can
 * claim any host. That is survivable here only because the IdP independently
 * rejects a `redirect_uri` it has not been told about — the header cannot widen
 * where the authorization code is delivered, it can only break the flow. An
 * explicit `FINOPS_PUBLIC_URL` removes even that.
 */
export function publicOrigin(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): string {
  const configured = env['FINOPS_PUBLIC_URL']?.trim()
  if (configured) return configured.replace(/\/+$/, '')

  const headers = request.headers
  const host = first(headers.get('x-forwarded-host')) ?? headers.get('host')
  const proto = first(headers.get('x-forwarded-proto'))

  if (host) {
    // No forwarded scheme means no proxy declared one. Localhost is the
    // development case and is http; anything else reachable by name is https.
    const scheme = proto ?? (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https')
    return `${scheme}://${host}`
  }

  return new URL(request.url).origin
}

/** A forwarded header may be a comma-separated chain; the client is first. */
function first(value: string | null): string | null {
  if (!value) return null
  const head = value.split(',')[0]?.trim()
  return head && head.length > 0 ? head : null
}

/** Where the IdP sends the browser back. One path, derived in one place. */
export function redirectUri(request: Request, env?: Record<string, string | undefined>): string {
  return `${publicOrigin(request, env)}/api/auth/callback`
}
