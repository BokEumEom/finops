import { describe, expect, it } from 'vitest'
import { mintLoginState, safeReturnTo, verifyLoginState, type LoginState } from './login-state'

const SECRET = 'a'.repeat(32)
const OTHER = 'b'.repeat(32)

const state: LoginState = {
  state: 'st',
  nonce: 'no',
  verifier: 've',
  returnTo: '/commitments?range=6m',
}

describe('login state cookie', () => {
  it('round-trips the handshake material', async () => {
    expect(await verifyLoginState(await mintLoginState(state, SECRET), SECRET)).toEqual(state)
  })

  it('rejects a cookie signed with a different secret', async () => {
    expect(await verifyLoginState(await mintLoginState(state, OTHER), SECRET)).toBeNull()
  })

  it('treats a missing cookie as no handshake in progress', async () => {
    expect(await verifyLoginState(undefined, SECRET)).toBeNull()
    expect(await verifyLoginState('garbage', SECRET)).toBeNull()
  })

  /**
   * The session cookie and this one share a secret but not an audience, so a
   * session cannot be presented as a completed handshake or the reverse.
   */
  it('does not accept a session token in its place', async () => {
    const { mintSession } = await import('./session')
    const session = await mintSession({ subject: 'u', role: 'admin' }, SECRET, 8)

    expect(await verifyLoginState(session, SECRET)).toBeNull()
  })
})

describe('safeReturnTo', () => {
  it('keeps a path within the app, including its query', () => {
    expect(safeReturnTo('/allocation?grain=month')).toBe('/allocation?grain=month')
  })

  /**
   * `?next=` is attacker-controlled. Echoing it into a redirect turns a domain
   * people trust into a phishing hop, and the login page is the highest-value
   * place to do that.
   */
  it('refuses an absolute URL', () => {
    expect(safeReturnTo('https://evil.example/harvest')).toBe('/')
  })

  it('refuses a protocol-relative URL, which is an absolute URL wearing a slash', () => {
    expect(safeReturnTo('//evil.example/harvest')).toBe('/')
  })

  it('refuses a backslash, which some browsers normalise to a slash', () => {
    expect(safeReturnTo('/\\evil.example')).toBe('/')
  })

  it('falls back when there is nothing to return to', () => {
    expect(safeReturnTo(null)).toBe('/')
    expect(safeReturnTo('')).toBe('/')
  })
})
