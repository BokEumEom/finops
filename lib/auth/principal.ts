/**
 * Who is looking, and what they are allowed to change.
 *
 * Deliberately free of imports: this type crosses the edge runtime (middleware),
 * the Node runtime (route handlers), and React Server Components. Anything it
 * pulled in would have to work in all three.
 *
 * **Two roles, and the split is about mutation rather than sensitivity.** A
 * FinOps tool that hides spend from the engineers producing it has defeated its
 * own purpose — the whole argument for this dashboard is that cost becomes an
 * engineering signal when engineers can see it. So `viewer` reads everything.
 * What `admin` gates is the ability to repoint the dashboard at a different
 * account, which is a different question from who may read the bill.
 */

export type Role = 'viewer' | 'admin'

export const ROLES: readonly Role[] = ['viewer', 'admin']

export interface Principal {
  /**
   * The IdP's stable identifier — the `sub` claim.
   *
   * Not the email. Addresses get reassigned when someone leaves, and an audit
   * trail keyed on a reused address attributes one person's reads to another.
   */
  readonly subject: string
  readonly email?: string
  readonly name?: string
  readonly role: Role
}

export function isRole(value: unknown): value is Role {
  return value === 'viewer' || value === 'admin'
}

/**
 * The one authorization question the product currently asks.
 *
 * A function rather than `principal.role === 'admin'` at each call site, so that
 * adding a third role later is one edit instead of a search. Null is denied:
 * an unauthenticated request is not an administrator, and defaulting the other
 * way is the mistake that makes an auth system decorative.
 */
export function canAdminister(principal: Principal | null | undefined): boolean {
  return principal?.role === 'admin'
}

/**
 * A display name that is never empty.
 *
 * Not every IdP returns `name`, and some return neither name nor email for
 * service principals. Falling back to the subject keeps the account menu from
 * rendering a blank where a person should be.
 */
export function displayName(principal: Principal): string {
  return principal.name ?? principal.email ?? principal.subject
}
