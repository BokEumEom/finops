import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { scanPolicy } from './readonly-policy'

/**
 * The checker is tested, not just the templates.
 *
 * An earlier version of the pattern required a three-character service prefix,
 * so it skipped every `ce:` action — the entire Cost Explorer grant, which is
 * most of the policy — and still printed a confident pass. A guard that has
 * never been observed to reject anything is not a guard.
 */
describe('read-only policy scanner', () => {
  it('rejects a Cost Explorer write action', () => {
    const result = scanPolicy('  - ce:UpdateAnomalyMonitor\n', 'probe.yaml')

    expect(result.violations.map((v) => v.action)).toEqual(['ce:UpdateAnomalyMonitor'])
  })

  it('sees two-character service prefixes at all', () => {
    // The specific regression: `ce` is two characters.
    const result = scanPolicy('  - ce:GetCostAndUsage\n', 'probe.yaml')

    expect(result.actionsChecked).toBe(1)
    expect(result.violations).toEqual([])
  })

  it.each([
    's3:PutObject',
    'ec2:TerminateInstances',
    'budgets:ModifyBudget',
    'iam:CreateRole',
    'organizations:LeaveOrganization',
  ])('rejects %s', (action) => {
    expect(scanPolicy(`  - ${action}\n`, 'probe.yaml').violations).toHaveLength(1)
  })

  it.each(['ce:GetCostAndUsage', 'budgets:ViewBudget', 'organizations:ListAccounts', 's3:GetObject'])(
    'accepts %s',
    (action) => {
      expect(scanPolicy(`  - ${action}\n`, 'probe.yaml').violations).toEqual([])
    },
  )

  it('allows sts:AssumeRole, which reaches the role rather than being granted by it', () => {
    expect(scanPolicy('  Action: sts:AssumeRole\n', 'probe.yaml').violations).toEqual([])
  })

  it('ignores actions named only in comments', () => {
    const result = scanPolicy('  # never grant ec2:TerminateInstances here\n', 'probe.yaml')

    expect(result.violations).toEqual([])
  })

  it('passes the shipped CloudFormation template', () => {
    const content = readFileSync('deploy/cloudformation/finops-readonly-role.yaml', 'utf8')
    const result = scanPolicy(content, 'finops-readonly-role.yaml')

    expect(result.violations).toEqual([])
    // Guards against the pattern silently matching nothing.
    expect(result.actionsChecked).toBeGreaterThan(25)
  })
})
