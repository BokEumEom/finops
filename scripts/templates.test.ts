import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * The templates are checked against what the documentation tells people to type.
 *
 * `cfn-lint` validates that a template is well-formed and that its actions
 * exist. It cannot know that `docs/aws-setup.md` instructs a developer to pass
 * the output of `aws sts get-caller-identity` into a parameter whose pattern
 * rejected user ARNs — so the read-only setup that exists to stop people running
 * as administrator failed at step one, and sent them back to running as
 * administrator.
 */

function allowedPattern(file: string, parameter: string): RegExp {
  const template = readFileSync(file, 'utf8')
  const section = template.slice(template.indexOf(`  ${parameter}:`))
  const match = section.match(/AllowedPattern:\s*'([^']+)'/)
  if (!match?.[1]) throw new Error(`No AllowedPattern found for ${parameter} in ${file}`)
  return new RegExp(match[1])
}

describe('finops-readonly-role.yaml HubRoleArn', () => {
  const pattern = allowedPattern('deploy/cloudformation/finops-readonly-role.yaml', 'HubRoleArn')

  it.each([
    ['a hub role, as on Vercel', 'arn:aws:iam::111111111111:role/FinOpsDashboardHub'],
    ['a task role, as on ECS', 'arn:aws:iam::111111111111:role/FinOpsDashboardTask'],
    // The regression: `aws sts get-caller-identity` returns this for a developer.
    ['an IAM user, as on a laptop', 'arn:aws:iam::571279452153:user/someone@example.com'],
    ['a path-scoped role', 'arn:aws:iam::111111111111:role/team/finops/Reader'],
    ['GovCloud', 'arn:aws-us-gov:iam::111111111111:role/FinOpsDashboardHub'],
  ])('accepts %s', (_case, arn) => {
    expect(pattern.test(arn)).toBe(true)
  })

  it.each([
    ['an account root', 'arn:aws:iam::111111111111:root'],
    ['a group', 'arn:aws:iam::111111111111:group/finops'],
    ['a malformed account id', 'arn:aws:iam::12345:role/Thing'],
    ['not an ARN at all', 'FinOpsDashboardHub'],
  ])('rejects %s', (_case, arn) => {
    expect(pattern.test(arn)).toBe(false)
  })

  it('matches what the documentation tells people to run', () => {
    // docs/aws-setup.md pipes `get-caller-identity --query Arn` straight into
    // this parameter. If that stops being accepted, the docs are wrong again.
    const documented = readFileSync('docs/aws-setup.md', 'utf8')
    expect(documented).toContain('HubRoleArn="$(aws sts get-caller-identity --query Arn --output text)"')
    expect(pattern.test('arn:aws:iam::571279452153:user/bokeum.eom@bepsolar.com')).toBe(true)
  })
})
