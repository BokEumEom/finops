/**
 * The read-only policy check, as a pure function so it can be tested.
 *
 * The project promises it "never asks for a permission that would let it modify
 * anything". That promise is one careless commit away from being false, and
 * nobody reviewing a 200-line CloudFormation diff reliably spots a single added
 * verb. So it is checked mechanically — and the checker itself is tested,
 * because an earlier version silently skipped every `ce:` action while
 * reporting a confident pass.
 */

/** The only verbs a read-only tool may request. */
export const READ_VERBS = /^(Get|List|Describe|View|BatchGet|Search|Query|Lookup)/

/**
 * Matches `service:Action` in a policy document.
 *
 * Deliberately loose: better to flag something harmless and force an explicit
 * allowance than to miss a write because the pattern was too clever. The service
 * prefix allows two characters — requiring three is what hid `ce:` before.
 */
export const ACTION_PATTERN = /\b([a-z][a-z0-9-]+):([A-Z][A-Za-z0-9]*)\b/g

/**
 * Strings that look like IAM actions but are not grants.
 *
 * `sts:AssumeRole` is how the role is *reached*, not something it can do, and it
 * appears in a trust policy rather than a permission policy.
 */
export const ALLOWED_NON_READ = new Set([
  'sts:AssumeRole',
  'sts:AssumeRoleWithWebIdentity',
  'sts:ExternalId',
])

export interface Violation {
  readonly file: string
  readonly action: string
  readonly line: number
}

export interface ScanResult {
  readonly violations: readonly Violation[]
  readonly actionsChecked: number
}

export function scanPolicy(content: string, file: string): ScanResult {
  const violations: Violation[] = []
  let actionsChecked = 0

  content.split('\n').forEach((line, index) => {
    // Comments explain policy; they do not grant it.
    const code = line.replace(/#.*$/, '').replace(/\/\/.*$/, '')

    for (const match of code.matchAll(ACTION_PATTERN)) {
      const action = `${match[1]}:${match[2]}`
      if (ALLOWED_NON_READ.has(action)) continue

      actionsChecked += 1
      if (!READ_VERBS.test(match[2] ?? '')) {
        violations.push({ file, action, line: index + 1 })
      }
    }
  })

  return { violations, actionsChecked }
}
