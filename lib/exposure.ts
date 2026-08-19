import 'server-only'
import { detectHost, type HostInfo } from '@finops/core'
import { readOidcConfig } from './auth/config'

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
  /** Which host, so the UI can give advice that matches the infrastructure. */
  readonly platform: HostInfo['platform']
}

/**
 * How this deployment is protected.
 *
 * `external` and `public` exist because the alternative is a permanent banner an
 * operator cannot dismiss, which is how warnings get ignored. Both are explicit
 * assertions by whoever runs it, recorded in the environment.
 */
export type AuthMode =
  /** Single sign-on against the organization's IdP, with viewer/admin roles. */
  | 'oidc'
  /** The built-in gate: both Basic auth variables are set. */
  | 'builtin'
  /** A reverse proxy, VPN, IdP, or ALB authorizer sits in front. Operator-asserted. */
  | 'external'
  /** Deliberately open — a seeded public demo. Operator-asserted. */
  | 'public'
  /**
   * OIDC is half-configured, so the middleware is refusing every request.
   *
   * Not an exposure — nothing is being served — but it is not protection either,
   * and calling it `builtin` would report a broken deployment as a healthy one.
   */
  | 'misconfigured'
  /** Nothing is protecting this. */
  | 'none'

export function readAuthMode(env: Record<string, string | undefined> = process.env): AuthMode {
  // Derived from the variables the middleware actually reads, not from a
  // separate declaration that could disagree with it. OIDC is checked first
  // because the middleware resolves it first: where both are configured, Basic
  // is the machine path and single sign-on is how the deployment is protected.
  const oidc = readOidcConfig(env)
  if (oidc.status === 'configured') return 'oidc'
  if (oidc.status === 'invalid') return 'misconfigured'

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

  // Returns the fact, not the sentence. Composing the message here would have
  // meant a security warning that stayed English while the rest of the page
  // spoke Korean — the one banner that most needs to be understood.
  return { platform: host.platform }
}
