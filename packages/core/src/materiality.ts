/**
 * What counts as worth saying, in one place.
 *
 * This started inside `digest.ts` and was imported by `findings.ts`. Once the
 * digest adopted the findings layer the arrow pointed both ways, and a constant
 * that two modules need is not a reason for them to depend on each other. It is
 * its own module for the same reason it is a constant: there is one answer to
 * "how small is too small to mention", and both surfaces have to give it.
 */

/**
 * A movement must be at least this share of the period total to be named.
 *
 * A rank alone is not a filter: the top three movers of a flat week are still
 * the top three, and listing $66 against a $59,533 bill is how a report teaches
 * people to skim past it. Share of the total rather than share of the movement,
 * because in a flat week the movement itself is small and every mover would
 * clear a share-of-movement bar.
 *
 * Verified to earn its place: account 571279452153 returns seventeen anomalies
 * in a default range whose summed impact is $112 against a floor of $418. A
 * confident list of seventeen items worth $6 each is the failure this prevents.
 */
export const MOVER_FLOOR = 0.01
