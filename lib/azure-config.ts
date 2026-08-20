import { z } from 'zod'
import type { Connection } from '@finops/core'

/**
 * Azure connection configuration, read from the environment.
 *
 * **This one does hold a secret, and that difference is worth stating rather
 * than smoothing over.** The AWS path federates: a role ARN and an external id
 * are useless without the identity permitted to assume the role, so a leaked
 * config file is not a leaked credential. Azure client credentials are not like
 * that. `FINOPS_AZURE_CLIENT_SECRET` is a password for a service principal, and
 * anybody who reads it can read the bill.
 *
 * Workload identity federation removes it — an Entra app can trust an OIDC
 * issuer the same way an IAM role does — and it is the right next step. It is
 * not built. Saying so beats implying parity with the AWS path, which is
 * genuinely better and got that way on purpose.
 *
 * Grant the service principal **Cost Management Reader** on the scope and
 * nothing else. There is no Azure equivalent of `scripts/assert-readonly-policy.ts`
 * here, because there is no policy document to check — the role is assigned in
 * Azure, out of this repository's sight.
 */
const scopeSchema = z.object({
  /** A subscription id, or a full scope path starting with `/`. */
  id: z.string().min(1),
  name: z.string().min(1),
})

const scopesSchema = z.array(scopeSchema).min(1)

export interface AzureConfig {
  readonly connections: readonly Connection[]
  readonly tenantId: string
  readonly clientId: string
  readonly clientSecret: string
  /** `Cost` on Microsoft Customer Agreement scopes, `PreTaxCost` on Enterprise Agreement ones. */
  readonly costColumn: 'Cost' | 'PreTaxCost'
}

export type AzureConfigResult =
  | { readonly configured: true; readonly config: AzureConfig }
  | { readonly configured: false; readonly reason: string }

/**
 * Resolve Azure configuration, or explain why there is none.
 *
 * Partial configuration is a *reason*, not a silent fallback to seed mode with
 * no explanation. "I set three of the four variables" is the state an operator
 * actually reaches, and it is the one the message has to name — the same rule
 * the authentication gate arrived at, where a half-configured deployment denies
 * every request with a 503 naming the variable that is missing.
 */
export function readAzureConfig(
  env: Record<string, string | undefined> = process.env,
): AzureConfigResult {
  const tenantId = env['FINOPS_AZURE_TENANT_ID']?.trim()
  const clientId = env['FINOPS_AZURE_CLIENT_ID']?.trim()
  const clientSecret = env['FINOPS_AZURE_CLIENT_SECRET']?.trim()
  const rawScopes = env['FINOPS_AZURE_SCOPES']?.trim()

  const present = [tenantId, clientId, clientSecret, rawScopes].filter(Boolean).length
  if (present === 0) {
    return { configured: false, reason: 'No Azure environment variables are set.' }
  }

  const missing = [
    tenantId ? null : 'FINOPS_AZURE_TENANT_ID',
    clientId ? null : 'FINOPS_AZURE_CLIENT_ID',
    clientSecret ? null : 'FINOPS_AZURE_CLIENT_SECRET',
    rawScopes ? null : 'FINOPS_AZURE_SCOPES',
  ].filter((name): name is string => name !== null)

  if (missing.length > 0 || !tenantId || !clientId || !clientSecret || !rawScopes) {
    return {
      configured: false,
      reason: `Azure is partly configured: ${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} not set.`,
    }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawScopes)
  } catch (error) {
    return {
      configured: false,
      reason: `FINOPS_AZURE_SCOPES is not valid JSON: ${(error as Error).message}`,
    }
  }

  const result = scopesSchema.safeParse(parsed)
  if (!result.success) {
    return {
      configured: false,
      reason: `FINOPS_AZURE_SCOPES is malformed. ${z.prettifyError(result.error)}`,
    }
  }

  const costColumn = env['FINOPS_AZURE_COST_COLUMN']?.trim()
  if (costColumn !== undefined && costColumn !== 'Cost' && costColumn !== 'PreTaxCost') {
    return {
      configured: false,
      reason: `FINOPS_AZURE_COST_COLUMN must be "Cost" or "PreTaxCost", not "${costColumn}".`,
    }
  }

  return {
    configured: true,
    config: {
      connections: result.data.map((scope) => ({
        id: scope.id,
        providerId: 'azure' as const,
        displayName: scope.name,
      })),
      tenantId,
      clientId,
      clientSecret,
      costColumn: costColumn ?? 'Cost',
    },
  }
}
