/**
 * Generate the seed dataset — unless this build does not need it.
 *
 * Skipping is not a micro-optimisation: generating it takes ~14 seconds and
 * produces a 65 MB artifact that a provider-backed deployment never opens, but
 * which was previously traced into every serverless function regardless.
 */
import { spawnSync } from 'node:child_process'
import { isProviderConfigured, shouldBundleSeed } from './build-mode'

if (!shouldBundleSeed()) {
  console.info(
    `Skipping seed generation: ${isProviderConfigured() ? 'a cloud provider is configured' : 'seed is disabled'}. ` +
      'Set FINOPS_FORCE_SEED=true to bundle it anyway (useful for demo deployments).',
  )
  process.exit(0)
}

const result = spawnSync('bun', ['run', '--cwd', 'packages/seed', 'build'], { stdio: 'inherit' })

if (result.error) {
  console.error('Seed generation failed to start:', result.error)
  process.exit(1)
}

process.exit(result.status ?? 1)
