import 'server-only'

/**
 * Detect a deployment that is publishing cloud spend to anyone who finds it.
 *
 * The dangerous configuration is quiet: a Hobby-plan production deployment with
 * live AWS data and no gate looks and behaves exactly like a correct one. The
 * only difference is who else can read it, and nothing in the product would
 * mention that.
 */
export interface ExposureWarning {
  readonly title: string
  readonly detail: string
}

export function checkExposure(env: Record<string, string | undefined> = process.env): ExposureWarning | null {
  // Local development is not an exposure.
  if (env['VERCEL_ENV'] !== 'production') return null

  const gated = Boolean(env['FINOPS_BASIC_AUTH_USER'] && env['FINOPS_BASIC_AUTH_PASSWORD'])
  if (gated) return null

  return {
    title: 'This deployment is not access-protected.',
    detail:
      'Anyone with the URL can read this cloud bill. Vercel Authentication covers preview ' +
      'deployments on every plan but leaves the production domain public below Pro. Either ' +
      'enable Deployment Protection for all deployments, or set FINOPS_BASIC_AUTH_USER and ' +
      'FINOPS_BASIC_AUTH_PASSWORD to turn on the built-in gate.',
  }
}
