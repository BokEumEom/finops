/**
 * AWS provider adapter — placeholder for milestone 2.
 *
 * It exists now so the architectural boundary is testable before there is
 * anything to protect: `lib/boundaries.test.ts` imports this package from the app
 * layer and asserts the lint rule rejects it. A rule that has never been observed
 * to fire is not enforcement.
 */
export const PROVIDER_ID = 'aws' as const
