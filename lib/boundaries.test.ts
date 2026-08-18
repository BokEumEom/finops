import { describe, expect, it } from 'vitest'
import { ESLint } from 'eslint'

/**
 * Guard the guard.
 *
 * This project's central claim — that adding a second cloud provider is one
 * adapter rather than a rewrite — rests entirely on the UI layer being unable to
 * import a provider package. That is enforced by an ESLint rule, and the rule
 * was silently passing everything until an import resolver was configured: it
 * could not map the `@finops/*` aliases to elements, so no import ever matched a
 * boundary. It looked exactly like a working rule.
 *
 * So the rule itself is tested. A lint rule nobody has watched fail is a comment.
 */
async function lint(filePath: string, code: string) {
  const eslint = new ESLint({ cwd: process.cwd() })
  const [result] = await eslint.lintText(code, { filePath })
  return result?.messages ?? []
}

const BOUNDARY_RULE = 'boundaries/dependencies'

describe('architectural boundaries', () => {
  it('rejects a provider import from the app layer', async () => {
    const messages = await lint(
      'app/probe.ts',
      `import { PROVIDER_ID } from '@finops/provider-aws'\nexport const id = PROVIDER_ID\n`,
    )

    expect(messages.map((m) => m.ruleId)).toContain(BOUNDARY_RULE)
  })

  it('rejects a provider import from a shared component', async () => {
    const messages = await lint(
      'components/probe.ts',
      `import { PROVIDER_ID } from '@finops/provider-aws'\nexport const id = PROVIDER_ID\n`,
    )

    expect(messages.map((m) => m.ruleId)).toContain(BOUNDARY_RULE)
  })

  it('rejects the core reaching back into the store', async () => {
    // The allocation engine must work on plain numbers, not on a database.
    const messages = await lint(
      'packages/core/src/probe.ts',
      `import { LibsqlCostStore } from '@finops/store'\nexport const s = LibsqlCostStore\n`,
    )

    expect(messages.map((m) => m.ruleId)).toContain(BOUNDARY_RULE)
  })

  it('allows the app layer to use the core and the store contract', async () => {
    const messages = await lint(
      'app/probe.ts',
      `import { allocate } from '@finops/core'\nimport type { CostStore } from '@finops/store'\nexport const a = allocate\nexport type S = CostStore\n`,
    )

    expect(messages.filter((m) => m.ruleId === BOUNDARY_RULE)).toEqual([])
  })

  it('allows a provider to depend on the FOCUS vocabulary', async () => {
    const messages = await lint(
      'packages/provider-aws/src/probe.ts',
      `import { DEFAULT_COST_METRIC } from '@finops/focus'\nexport const m = DEFAULT_COST_METRIC\n`,
    )

    expect(messages.filter((m) => m.ruleId === BOUNDARY_RULE)).toEqual([])
  })
})
