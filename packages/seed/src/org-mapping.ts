import { ACCOUNTS, TEAMS } from './catalog'
import { RENAME } from './series'

/**
 * The demo org chart.
 *
 * Two things in it are deliberate, for the same reason the commitment cliff is:
 * a mapping where nothing ever changed and everything is covered demonstrates
 * neither half of what this layer does.
 *
 *  1. **A rename.** `payments` retags to `billing` partway through the window.
 *     Both resolve to one entity, so the team stays one row and the months
 *     before the rename keep the department they had at the time.
 *  2. **A gap.** One team is left out, so the "tag values with no mapping" list
 *     has something in it. Org charts always lag reality, and a screen that only
 *     ever shows an empty backlog teaches nobody to check it.
 *  3. **Account rules.** Two accounts resolving to one owner, which is the thing
 *     an account rule does that a tag cannot: consolidate. `acme-legacy` is left
 *     out — the account nobody owns is exactly the row the unmapped list exists
 *     to surface, and on the account dimension it is the whole demonstration.
 *  4. **Resource patterns.** The generator writes the team into every resource
 *     name whether or not it also tagged it, which is what a real naming
 *     convention looks like. So the untagged resources on the Coverage screen
 *     have a probable owner written on them, and `dataeng` is left out there too
 *     — a column that always fills in reads as certainty, which this is not.
 */

/** Left out on purpose, to populate the unmapped backlog. */
const UNMAPPED_TEAM = 'dataeng'

/** Same reason, on the account dimension. See the catalog note beside it. */
const UNMAPPED_ACCOUNT = 'acme-legacy'

/**
 * Which owner each account rolls up to.
 *
 * Deliberately many-to-one: production and staging are one platform with two
 * accounts, and a report that lists them separately is describing AWS rather
 * than the organization.
 */
const ACCOUNT_OWNERS: Record<string, { entity: string; label: string; department: string }> = {
  'acme-prod': { entity: 'delivery-platform', label: 'Delivery Platform', department: 'Platform' },
  'acme-staging': { entity: 'delivery-platform', label: 'Delivery Platform', department: 'Platform' },
  'acme-data-platform': { entity: 'data-platform', label: 'Data Platform', department: 'Product' },
}

/** The day before the rename takes effect; `to` is inclusive. */
function dayBefore(iso: string): string {
  const at = new Date(`${iso}T00:00:00Z`)
  return new Date(at.getTime() - 86_400_000).toISOString().slice(0, 10)
}

export function buildOrgMappingCsv(): string {
  const header = 'match,key,value,entity,label,department,from,to'
  const rows: string[] = []

  for (const team of TEAMS) {
    if (team.id === UNMAPPED_TEAM) continue

    if (team.id === RENAME.from) {
      rows.push(
        `tag,team,${RENAME.from},${team.id},${team.name},${team.department},,${dayBefore(RENAME.on)}`,
      )
      rows.push(`tag,team,${RENAME.to},${team.id},${team.name},${team.department},${RENAME.on},`)
      continue
    }

    rows.push(`tag,team,${team.id},${team.id},${team.name},${team.department},,`)
  }

  // The account column is the id, not the name — `costByAccount` groups on
  // `SubAccountId` because that is the identifier that cannot drift, which is
  // the same argument the entity indirection makes one level up.
  for (const account of ACCOUNTS) {
    if (account.name === UNMAPPED_ACCOUNT) continue
    const owner = ACCOUNT_OWNERS[account.name]
    if (owner === undefined) continue

    rows.push(`account,,${account.id},${owner.entity},${owner.label},${owner.department},,`)
  }

  // Matched against the resource id, which carries the name — `elacomclo-order-2-2`
  // inside its ARN. The team id, not the tag value: a resource keeps the name it
  // was created with when the team retags, which is exactly why the convention
  // is worth reading and exactly why it is a hint rather than an allocation.
  for (const team of TEAMS) {
    if (team.id === UNMAPPED_TEAM) continue
    const named = team.id === RENAME.to ? RENAME.from : team.id

    rows.push(`resource,,*-${named}-*,${team.id},${team.name},${team.department},,`)
  }

  return [header, ...rows].join('\n') + '\n'
}
