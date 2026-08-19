import { TEAMS } from './catalog'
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
 */

/** Left out on purpose, to populate the unmapped backlog. */
const UNMAPPED_TEAM = 'dataeng'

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

  return [header, ...rows].join('\n') + '\n'
}
