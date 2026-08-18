import { describe, expect, it } from 'vitest'
import { readAwsConfig } from './aws-config'

const ROLE = 'arn:aws:iam::123456789012:role/FinOpsDashboardReadOnly'
const HUB = 'arn:aws:iam::999999999999:role/FinOpsDashboardHub'
const EXTERNAL_ID = 'a'.repeat(24)

describe('readAwsConfig', () => {
  it('falls back to seed mode when nothing is configured', () => {
    const result = readAwsConfig({})

    // Not an error: no AWS is the normal state for a contributor and a demo.
    expect(result).toMatchObject({ configured: false })
  })

  it('refuses a cross-account role with no ExternalId', () => {
    // This is the confused-deputy problem, and it fails open — everything works,
    // and any principal the trust policy's issuer recognises can also assume the
    // role. It has to be rejected at startup, not warned about.
    const result = readAwsConfig({
      FINOPS_AWS_HUB_ROLE_ARN: HUB,
      FINOPS_AWS_ACCOUNTS: JSON.stringify([{ id: '1', name: 'prod', roleArn: ROLE }]),
    })

    expect(result.configured).toBe(false)
    if (!result.configured) {
      expect(result.reason).toMatch(/externalId/i)
      expect(result.reason).toMatch(/prod/)
    }
  })

  it('accepts a cross-account role guarded by an ExternalId', () => {
    const result = readAwsConfig({
      FINOPS_AWS_HUB_ROLE_ARN: HUB,
      FINOPS_AWS_ACCOUNTS: JSON.stringify([
        { id: '1', name: 'prod', roleArn: ROLE, externalId: EXTERNAL_ID },
      ]),
    })

    expect(result.configured).toBe(true)
    if (result.configured) {
      expect(result.config.connections).toHaveLength(1)
      expect(result.config.hubRoleArn).toBe(HUB)
    }
  })

  it('allows an account with no role at all — that is host identity, not cross-account', () => {
    const result = readAwsConfig({
      FINOPS_AWS_ENABLED: 'true',
      FINOPS_AWS_ACCOUNTS: JSON.stringify([{ id: '1', name: 'self' }]),
    })

    expect(result.configured).toBe(true)
  })

  it('rejects a malformed role ARN rather than failing at request time', () => {
    const result = readAwsConfig({
      FINOPS_AWS_ACCOUNTS: JSON.stringify([
        { id: '1', name: 'prod', roleArn: 'FinOpsDashboardReadOnly', externalId: EXTERNAL_ID },
      ]),
      FINOPS_AWS_ENABLED: 'true',
    })

    expect(result.configured).toBe(false)
  })

  it('explains malformed JSON instead of crashing the page', () => {
    const result = readAwsConfig({ FINOPS_AWS_ACCOUNTS: '{not json' })

    expect(result.configured).toBe(false)
    if (!result.configured) expect(result.reason).toMatch(/not valid JSON/i)
  })

  it('reads a budget ceiling, and ignores a nonsensical one', () => {
    const base = { FINOPS_AWS_ENABLED: 'true' }

    expect(readAwsConfig({ ...base, FINOPS_API_BUDGET_USD: '5' })).toMatchObject({
      config: { budgetCeilingUsd: 5 },
    })
    expect(readAwsConfig({ ...base, FINOPS_API_BUDGET_USD: '-1' })).toMatchObject({
      config: { budgetCeilingUsd: 2 },
    })
    expect(readAwsConfig({ ...base, FINOPS_API_BUDGET_USD: 'lots' })).toMatchObject({
      config: { budgetCeilingUsd: 2 },
    })
  })

  it('never reads an access key from the environment', () => {
    // Deliberate: the OIDC path exists so there is no long-lived credential to
    // store, and honouring a key variable would quietly reintroduce one.
    const result = readAwsConfig({
      AWS_ACCESS_KEY_ID: 'AKIAEXAMPLE',
      AWS_SECRET_ACCESS_KEY: 'secret',
    })

    expect(result.configured).toBe(false)
  })
})
