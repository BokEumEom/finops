import { describe, expect, it } from 'vitest'
import { isProviderConfigured, shouldBundleSeed } from './build-mode'

/**
 * The seeded dataset is ~65 MB and is read by exactly one code path, which only
 * runs when no provider is configured. It was previously traced into every
 * serverless function regardless — dead weight on cold starts and on the 250 MB
 * function ceiling, in a deployment where nothing ever opened it.
 */
describe('shouldBundleSeed', () => {
  it('bundles the seed when nothing else can supply data', () => {
    expect(shouldBundleSeed({})).toBe(true)
  })

  it.each([
    ['FINOPS_AWS_ENABLED', 'true'],
    ['FINOPS_AWS_HUB_ROLE_ARN', 'arn:aws:iam::111111111111:role/Hub'],
    ['FINOPS_AWS_ACCOUNTS', '[{"id":"1","name":"prod"}]'],
  ])('skips it when %s is set', (key, value) => {
    expect(shouldBundleSeed({ [key]: value })).toBe(false)
  })

  it('treats blank values as unset rather than as configuration', () => {
    // An empty Vercel environment variable is a common way to "remove" one.
    expect(shouldBundleSeed({ FINOPS_AWS_HUB_ROLE_ARN: '   ' })).toBe(true)
    expect(shouldBundleSeed({ FINOPS_AWS_ENABLED: '' })).toBe(true)
  })

  it('honours an explicit opt-in, for demo deployments that want both paths', () => {
    expect(shouldBundleSeed({ FINOPS_AWS_ENABLED: 'true', FINOPS_FORCE_SEED: 'true' })).toBe(true)
  })

  it('agrees with the provider check it mirrors', () => {
    const env = { FINOPS_AWS_ENABLED: 'true' }
    expect(isProviderConfigured(env)).toBe(true)
    expect(shouldBundleSeed(env)).toBe(false)
  })
})
