import { BudgetsClient, DescribeBudgetsCommand } from '@aws-sdk/client-budgets'
import type { Budget, Connection } from '@finops/core'
import { assumeMemberRole, resolveHostCredentials, toProviderError } from './credentials'

/**
 * AWS Budgets.
 *
 * Unlike Cost Explorer, `budgets:DescribeBudgets` is free and regional to
 * us-east-1, so it is not charged against the API budget guard.
 */
export async function listAwsBudgets(
  connection: Connection,
  accountId: string,
  hubRoleArn: string | undefined,
): Promise<readonly Budget[]> {
  const context = { region: 'us-east-1', ...(hubRoleArn ? { hubRoleArn } : {}) }

  const credentials = connection.roleArn
    ? await assumeMemberRole(context, connection.roleArn, connection.externalId)
    : resolveHostCredentials(context)

  const client = new BudgetsClient({
    region: 'us-east-1',
    ...(credentials ? { credentials } : {}),
  })

  try {
    const response = await client.send(
      new DescribeBudgetsCommand({ AccountId: accountId, MaxResults: 100 }),
    )

    return (response.Budgets ?? [])
      .filter((budget) => budget.BudgetType === 'COST')
      .map((budget) => {
        const limit = Number(budget.BudgetLimit?.Amount ?? 0)
        const actual = Number(budget.CalculatedSpend?.ActualSpend?.Amount ?? 0)
        // AWS supplies its own forecast; using it beats recomputing a run rate
        // that would disagree with what the AWS console shows the same team.
        const forecast = Number(budget.CalculatedSpend?.ForecastedSpend?.Amount ?? actual)

        return {
          id: budget.BudgetName ?? 'budget',
          name: budget.BudgetName ?? 'Unnamed budget',
          scope: 'account' as const,
          scopeValue: connection.displayName,
          monthlyLimit: limit,
          actual,
          forecast,
        }
      })
  } catch (error) {
    throw toProviderError(error, connection.roleArn)
  }
}
