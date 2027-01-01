import { describe, expect, it } from 'vitest'
import { isBuddyGoogleVerified, normalizeBuddyStudentId, normalizeInstitutionalEmail, safeBuddyReturnPath, sessionUsedOAuth, splitList } from './buddyConfig'

describe('normalizeInstitutionalEmail', () => {
  it('accepts the exact configured domain, case-insensitively', () => {
    expect(normalizeInstitutionalEmail('  Rahim.Uddin@AUST.EDU ', 'aust.edu')).toBe('rahim.uddin@aust.edu')
  })
  it.each(['a@gmail.com', 'a@outlook.com', 'a@yahoo.com', 'a@notaust.edu', 'a@aust.edu.com', 'a@sub.aust.edu', 'aust.edu@gmail.com', 'a@b@aust.edu', '@aust.edu', 'a b@aust.edu'])(
    'rejects %s',
    (e) => expect(normalizeInstitutionalEmail(e, 'aust.edu')).toBeNull(),
  )
})

describe('normalizeBuddyStudentId', () => {
  it('accepts up to 19 digits', () => {
    expect(normalizeBuddyStudentId('00724105101019')).toBe('00724105101019')
    expect(normalizeBuddyStudentId(' 200104123 ')).toBe('200104123')
  })
  it.each(['20.01.04.123', '20010412a', '2001-04123', '12345678901234567890', ''])('rejects %s', (id) => expect(normalizeBuddyStudentId(id)).toBeNull())
})

describe('splitList', () => {
  it('dedupes and trims', () => expect(splitList('a, b,,a\n c')).toEqual(['a', 'b', 'c']))
})

describe('isBuddyGoogleVerified', () => {
  const google = (email: string, extra: Record<string, unknown> = {}) => ({
    provider: 'google',
    identity_data: { email, email_verified: true, ...extra },
  })
  const user = (email: string, identities: unknown[], app_metadata: Record<string, unknown> = {}) =>
    ({ email, identities, app_metadata }) as unknown as Parameters<typeof isBuddyGoogleVerified>[0]

  it('accepts a verified Google identity on exactly the domain', () => {
    expect(isBuddyGoogleVerified(user('Rahim@aust.edu', [google('rahim@aust.edu')]), 'aust.edu')).toBe(true)
    expect(isBuddyGoogleVerified(user('rahim@aust.edu', [google('rahim@aust.edu', { custom_claims: { hd: 'aust.edu' } })]), 'aust.edu')).toBe(true)
  })
  it.each([
    ['another domain', user('rahim@gmail.com', [google('rahim@gmail.com')])],
    ['a look-alike domain', user('rahim@aust.edu.evil.com', [google('rahim@aust.edu.evil.com')])],
    ['a subdomain', user('rahim@cse.aust.edu', [google('rahim@cse.aust.edu')])],
    ['an unverified Google email', user('rahim@aust.edu', [google('rahim@aust.edu', { email_verified: false })])],
    ['a Google identity for another address', user('rahim@aust.edu', [google('karim@aust.edu')])],
    ['another hosted domain', user('rahim@aust.edu', [google('rahim@aust.edu', { custom_claims: { hd: 'example.com' } })])],
    ['only an email/password identity', user('rahim@aust.edu', [{ provider: 'email', identity_data: { email: 'rahim@aust.edu', email_verified: true } }])],
    ['no user', null],
  ])('rejects %s', (_, u) => expect(isBuddyGoogleVerified(u, 'aust.edu')).toBe(false))
  it('accepts admin-verified accounts on the domain only', () => {
    expect(isBuddyGoogleVerified(user('a@aust.edu', [], { buddy_admin_verified: true }), 'aust.edu')).toBe(true)
    expect(isBuddyGoogleVerified(user('a@gmail.com', [], { buddy_admin_verified: true }), 'aust.edu')).toBe(false)
  })
})

describe('safeBuddyReturnPath', () => {
  it.each(['/buddy', '/buddy/new', '/buddy/posts/1?x=1'])('keeps %s', (p) => expect(safeBuddyReturnPath(p)).toBe(p))
  it.each(['https://evil.com', '//evil.com', '/buddyx', '/admin', null, 42])('replaces %s', (p) => expect(safeBuddyReturnPath(p)).toBe('/buddy'))
})

describe('sessionUsedOAuth', () => {
  const token = (claims: object) => `h.${btoa(JSON.stringify(claims)).replace(/=+$/, '')}.s`
  it('accepts sessions created by OAuth', () => {
    expect(sessionUsedOAuth(token({ amr: [{ method: 'oauth', timestamp: 1 }] }))).toBe(true)
  })
  it('rejects password, OTP and malformed tokens', () => {
    expect(sessionUsedOAuth(token({ amr: [{ method: 'password', timestamp: 1 }] }))).toBe(false)
    expect(sessionUsedOAuth(token({ amr: [{ method: 'otp', timestamp: 1 }] }))).toBe(false)
    expect(sessionUsedOAuth(token({}))).toBe(false)
    expect(sessionUsedOAuth('not-a-jwt')).toBe(false)
    expect(sessionUsedOAuth(null)).toBe(false)
  })
})
