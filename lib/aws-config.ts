import { z } from 'zod'
import type { Connection } from '@finops/core'

/**
 * AWS connection configuration, read from the environment.
 *
 * Everything here is configuration, not secrets: a role ARN and an external ID
 * are useless without the federated identity permitted to assume the role. There
 * is deliberately no access-key variable, and adding one would defeat the point
 * of the OIDC path.
 */
const accountSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** Role to assume in this account. Omit to read with the host identity. */
  roleArn: z
    .string()
    .regex(/^arn:aws[a-z-]*:iam::\d{12}:role\/.+$/, 'must be an IAM role ARN')
    .optional(),
  externalId: z.string().min(1).optional(),
})

const accountsSchema = z.array(accountSchema).min(1)

export interface AwsConfig {
  readonly connections: readonly Connection[]
  readonly hubRoleArn?: string
  readonly budgetCeilingUsd: number
}

export type AwsConfigResult =
  | { readonly configured: true; readonly config: AwsConfig }
  | { readonly configured: false; readonly reason: string }

const DEFAULT_BUDGET_CEILING_USD = 2

/**
 * Resolve AWS configuration, or explain why there is none.
 *
 * Returns a reason rather than throwing, because "no AWS configured" is the
 * normal state for a contributor and a demo — the dashboard falls back to seed
 * mode and says so, instead of presenting an error page for a supported setup.
 */
export function readAwsConfig(env: Record<string, string | undefined> = process.env): AwsConfigResult {
  const hubRoleArn = env['FINOPS_AWS_HUB_ROLE_ARN']?.trim()
  const rawAccounts = env['FINOPS_AWS_ACCOUNTS']?.trim()
  const enabled = env['FINOPS_AWS_ENABLED']?.trim() === 'true'

  if (!hubRoleArn && !rawAccounts && !enabled) {
    return { configured: false, reason: 'No AWS environment variables are set.' }
  }

  const budgetCeilingUsd = positiveNumber(env['FINOPS_API_BUDGET_USD']) ?? DEFAULT_BUDGET_CEILING_USD

  if (!rawAccounts) {
    // Single-account mode: read the account the host identity already belongs to.
    return {
      configured: true,
      config: {
        connections: [
          { id: 'default', providerId: 'aws', displayName: 'AWS (host identity)' },
        ],
        ...(hubRoleArn ? { hubRoleArn } : {}),
        budgetCeilingUsd,
      },
    }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawAccounts)
  } catch (error) {
    return {
      configured: false,
      reason: `FINOPS_AWS_ACCOUNTS is not valid JSON: ${(error as Error).message}`,
    }
  }

  const result = accountsSchema.safeParse(parsed)
  if (!result.success) {
    return {
      configured: false,
      reason: `FINOPS_AWS_ACCOUNTS is malformed. ${z.prettifyError(result.error)}`,
    }
  }

  // A cross-account role without an ExternalId is the confused-deputy problem,
  // and it fails open rather than closed — everything works, and any principal
  // the issuer recognises can also assume the role. Refuse the configuration.
  const unguarded = result.data.filter((a) => a.roleArn && !a.externalId)
  if (unguarded.length > 0) {
    return {
      configured: false,
      reason:
        `These accounts declare a roleArn with no externalId: ${unguarded.map((a) => a.name).join(', ')}. ` +
        'A cross-account role without an ExternalId can be assumed by any principal the trust ' +
        'policy’s issuer recognises. Add one on both sides.',
    }
  }

  return {
    configured: true,
    config: {
      connections: result.data.map((account) => ({
        id: account.id,
        providerId: 'aws' as const,
        displayName: account.name,
        ...(account.roleArn ? { roleArn: account.roleArn } : {}),
        ...(account.externalId ? { externalId: account.externalId } : {}),
      })),
      ...(hubRoleArn ? { hubRoleArn } : {}),
      budgetCeilingUsd,
    },
  }
}

function positiveNumber(value: string | undefined): number | undefined {
  if (!value) return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}
