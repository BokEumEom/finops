/**
 * Build-time decision: does this deployment need the seed dataset?
 *
 * The seeded SQLite file is ~65 MB and is read by exactly one function —
 * `createSeedSource()`, which only runs when no cloud provider is configured. In
 * an AWS deployment it is never opened, yet it was still being traced into every
 * serverless function. That is dead weight on cold starts and on the 250 MB
 * function ceiling, paid on every request, for a file nothing reads.
 *
 * Both `next.config.ts` and the seed build step read this, so the decision is
 * made once rather than drifting between them.
 */

/**
 * Mirrors the runtime check in `lib/aws-config.ts`.
 *
 * Kept deliberately simple and duplicated rather than imported: this runs inside
 * the Next config loader before path aliases resolve, and a build that cannot
 * load its own config is a worse failure than two lines repeated.
 */
export function isProviderConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(
    env['FINOPS_AWS_HUB_ROLE_ARN']?.trim() ||
      env['FINOPS_AWS_ACCOUNTS']?.trim() ||
      env['FINOPS_AWS_ENABLED']?.trim() === 'true',
  )
}

/** True when the build should generate and bundle the seeded dataset. */
export function shouldBundleSeed(env: Record<string, string | undefined> = process.env): boolean {
  // An explicit opt-in wins, for demo deployments that want both paths available.
  if (env['FINOPS_FORCE_SEED']?.trim() === 'true') return true
  return !isProviderConfigured(env)
}
