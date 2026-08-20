import { describe, expect, it } from 'vitest'
import { readAzureConfig } from './azure-config'

const COMPLETE = {
  FINOPS_AZURE_TENANT_ID: 'tenant',
  FINOPS_AZURE_CLIENT_ID: 'client',
  FINOPS_AZURE_CLIENT_SECRET: 'secret',
  FINOPS_AZURE_SCOPES: '[{"id":"00000000-0000-0000-0000-000000000000","name":"Production"}]',
}

describe('readAzureConfig', () => {
  it('treats nothing set as the normal state, not as an error', () => {
    const result = readAzureConfig({})

    // A contributor with no Azure account is the common case, and the dashboard
    // falls back to seed mode. An error page for a supported setup is worse
    // than a sentence saying which mode is active.
    expect(result.configured).toBe(false)
    expect(result.configured === false && result.reason).toMatch(/No Azure environment variables/)
  })

  /**
   * The state an operator actually reaches.
   *
   * Nobody sets zero variables or four; they set three and deploy. A message
   * saying "Azure is not configured" is true and useless — the same reasoning
   * behind the authentication gate's 503, which names the missing variable
   * rather than reporting a generic failure.
   */
  it('names the variables that are missing when some are set', () => {
    const result = readAzureConfig({
      FINOPS_AZURE_TENANT_ID: 'tenant',
      FINOPS_AZURE_CLIENT_ID: 'client',
    })

    expect(result.configured).toBe(false)
    const reason = result.configured === false ? result.reason : ''
    expect(reason).toContain('FINOPS_AZURE_CLIENT_SECRET')
    expect(reason).toContain('FINOPS_AZURE_SCOPES')
    expect(reason).not.toContain('FINOPS_AZURE_TENANT_ID')
  })

  it('builds a connection per scope', () => {
    const result = readAzureConfig(COMPLETE)

    expect(result.configured).toBe(true)
    expect(result.configured && result.config.connections).toEqual([
      {
        id: '00000000-0000-0000-0000-000000000000',
        providerId: 'azure',
        displayName: 'Production',
      },
    ])
  })

  it('accepts a full scope path, not only a subscription id', () => {
    // An operator pasting from the Azure portal has a path, and a billing
    // account is a path that no subscription id pattern would accept.
    const result = readAzureConfig({
      ...COMPLETE,
      FINOPS_AZURE_SCOPES:
        '[{"id":"/providers/Microsoft.Billing/billingAccounts/70664866","name":"Enterprise"}]',
    })

    expect(result.configured && result.config.connections[0]?.id).toBe(
      '/providers/Microsoft.Billing/billingAccounts/70664866',
    )
  })

  it('explains malformed JSON rather than falling back silently', () => {
    const result = readAzureConfig({ ...COMPLETE, FINOPS_AZURE_SCOPES: '[{id:1}]' })

    expect(result.configured).toBe(false)
    expect(result.configured === false && result.reason).toMatch(/not valid JSON/)
  })

  it('refuses a cost column Azure does not have', () => {
    // `Cost` and `PreTaxCost` are the only two, and a typo would otherwise
    // reach Azure as an aggregation name and come back as an opaque 400.
    const result = readAzureConfig({ ...COMPLETE, FINOPS_AZURE_COST_COLUMN: 'PreTax' })

    expect(result.configured).toBe(false)
    expect(result.configured === false && result.reason).toContain('PreTax')
  })

  it('defaults the cost column to the Microsoft Customer Agreement name', () => {
    const result = readAzureConfig(COMPLETE)

    expect(result.configured && result.config.costColumn).toBe('Cost')
  })
})
