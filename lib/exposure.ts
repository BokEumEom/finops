import 'server-only'
import { detectHost, type HostInfo } from '@finops/core'

/**
 * Detect a deployment that is publishing cloud spend to anyone who finds it.
 *
 * The dangerous configuration is quiet: a production deployment with live AWS
 * data and no gate looks and behaves exactly like a correct one. The only
 * difference is who else can read it, and nothing in the product would mention
 * that.
 *
 * This check used to key on `VERCEL_ENV`, which meant it never fired on the
 * hosts where it matters most — a container on a public ALB, or a box with port
 * 3000 open. Production is a property of the process, not of one vendor.
 */
export interface ExposureWarning {
  readonly title: string
  readonly detail: string
}

/**
 * How this deployment is protected.
 *
 * `external` and `public` exist because the alternative is a permanent banner an
 * operator cannot dismiss, which is how warnings get ignored. Both are explicit
 * assertions by whoever runs it, recorded in the environment.
 */
export type AuthMode =
  /** The built-in gate: both Basic auth variables are set. */
  | 'builtin'
  /** A reverse proxy, VPN, IdP, or ALB authorizer sits in front. Operator-asserted. */
  | 'external'
  /** Deliberately open — a seeded public demo. Operator-asserted. */
  | 'public'
  /** Nothing is protecting this. */
  | 'none'

export function readAuthMode(env: Record<string, string | undefined> = process.env): AuthMode {
  // Derived from the variables the middleware actually reads, not from a
  // separate declaration that could disagree with it.
  if (env['FINOPS_BASIC_AUTH_USER'] && env['FINOPS_BASIC_AUTH_PASSWORD']) return 'builtin'

  const declared = env['FINOPS_AUTH_MODE']?.trim()
  if (declared === 'external') return 'external'
  if (declared === 'public') return 'public'

  return 'none'
}

export interface ExposureOptions {
  /** Synthetic data is not a disclosure — there is no bill to leak. */
  readonly isSeed?: boolean
  readonly env?: Record<string, string | undefined>
  readonly host?: HostInfo
}

export function checkExposure(options: ExposureOptions = {}): ExposureWarning | null {
  const env = options.env ?? process.env
  const host = options.host ?? detectHost(env)

  // Local development is not an exposure, and neither is a seeded demo: the
  // whole point of seed mode is that it is safe to publish.
  if (!host.isServingProduction) return null
  if (options.isSeed) return null

  if (readAuthMode(env) !== 'none') return null

  return {
    title: 'This deployment is not access-protected.',
    detail:
      `Anyone who can reach it can read this cloud bill. ${hostSpecificAdvice(host)} ` +
      'Set FINOPS_BASIC_AUTH_USER and FINOPS_BASIC_AUTH_PASSWORD to turn on the built-in gate, ' +
      'which covers /api/mcp as well. If something in front of this already authenticates ' +
      'requests, record that with FINOPS_AUTH_MODE=external.',
  }
}

function hostSpecificAdvice(host: HostInfo): string {
  switch (host.platform) {
    case 'vercel':
      return (
        'Vercel Authentication covers preview deployments on every plan but leaves the ' +
        'production domain public below Pro.'
      )
    case 'aws':
      return (
        'If this sits behind an internet-facing load balancer, add an authentication ' +
        'action to the listener or move it to an internal one.'
      )
    case 'container':
      return 'A published container port is reachable by anything that can route to the host.'
    case 'local':
      return ''
  }
}
