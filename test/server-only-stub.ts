/**
 * Stub for the `server-only` package under Vitest.
 *
 * The real package throws when imported outside a React Server Component, which
 * is exactly the guarantee we want in the app — so the fix is to satisfy it in
 * tests rather than to drop the import from modules that should keep it.
 */
export {}
