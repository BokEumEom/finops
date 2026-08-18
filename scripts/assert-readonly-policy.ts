/**
 * CI gate: fail the build if a write action appears in a published IAM policy.
 *
 * Run: bun run scripts/assert-readonly-policy.ts
 * The matching logic lives in ./readonly-policy.ts so it can be unit-tested.
 */
import { readdir, readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { scanPolicy, type Violation } from './readonly-policy'

const POLICY_DIRS = ['deploy/cloudformation', 'deploy/terraform']
const POLICY_EXTENSIONS = new Set(['.yaml', '.yml', '.json', '.tf'])

async function collectFiles(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    const nested = await Promise.all(
      entries.map(async (entry) => {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) return collectFiles(path)
        return POLICY_EXTENSIONS.has(extname(entry.name)) ? [path] : []
      }),
    )
    return nested.flat()
  } catch {
    // A directory that does not exist yet is not a failure.
    return []
  }
}

async function main(): Promise<void> {
  const files = (await Promise.all(POLICY_DIRS.map(collectFiles))).flat()

  if (files.length === 0) {
    console.error(`No policy files found under: ${POLICY_DIRS.join(', ')}`)
    process.exit(1)
  }

  const violations: Violation[] = []
  let actionsChecked = 0

  for (const file of files) {
    const result = scanPolicy(await readFile(file, 'utf8'), file)
    violations.push(...result.violations)
    actionsChecked += result.actionsChecked
  }

  if (violations.length > 0) {
    console.error('Write actions found in read-only IAM policies:\n')
    for (const violation of violations) {
      console.error(`  ${violation.file}:${violation.line}  ${violation.action}`)
    }
    console.error(
      '\nThis project grants only Get*, List*, Describe* and View* actions. If an action ' +
        'genuinely belongs here, add it to ALLOWED_NON_READ with a comment saying why — ' +
        'and reconsider, because it probably does not.',
    )
    process.exit(1)
  }

  console.info(
    `Read-only policy check passed: ${actionsChecked} actions across ${files.length} file(s), no write verbs.`,
  )
}

main().catch((error: unknown) => {
  console.error('Read-only policy check failed to run:', error)
  process.exit(1)
})
