import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

/**
 * Liveness probe for container orchestrators.
 *
 * This is the **only** unauthenticated route, so it deliberately says nothing: no
 * account identifiers, no provider configuration, no data-source state. An ECS
 * or Kubernetes health check has to be reachable before any credential exists,
 * and anything it reports is reported to the internet.
 *
 * It is liveness, not readiness. Returning unhealthy when AWS is misconfigured
 * would put the container into a restart loop over a problem restarting cannot
 * fix — and would take down the Connections page, which is where the operator
 * would have gone to diagnose it.
 */
export function GET(): NextResponse {
  return NextResponse.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } })
}
