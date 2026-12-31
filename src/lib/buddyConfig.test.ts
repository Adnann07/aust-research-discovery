import { describe, expect, it } from 'vitest'
import { normalizeBuddyStudentId, normalizeInstitutionalEmail, splitList } from './buddyConfig'

describe('normalizeInstitutionalEmail', () => {
  it('accepts the exact configured domain, case-insensitively', () => {
    expect(normalizeInstitutionalEmail('  Rahim.Uddin@PS.EDU ', 'ps.edu')).toBe('rahim.uddin@ps.edu')
  })
  it.each(['a@gmail.com', 'a@outlook.com', 'a@yahoo.com', 'a@notps.edu', 'a@ps.edu.com', 'a@sub.ps.edu', 'ps.edu@gmail.com', 'a@b@ps.edu', '@ps.edu', 'a ps@ps.edu'])(
    'rejects %s',
    (e) => expect(normalizeInstitutionalEmail(e, 'ps.edu')).toBeNull(),
  )
})

describe('normalizeBuddyStudentId', () => {
  it('strips separators', () => expect(normalizeBuddyStudentId('20.01.04.123', /^[0-9]{9}$/)).toBe('200104123'))
  it('rejects malformed IDs', () => {
    expect(normalizeBuddyStudentId('12345', /^[0-9]{9}$/)).toBeNull()
    expect(normalizeBuddyStudentId('20010412a', /^[0-9]{9}$/)).toBeNull()
  })
})

describe('splitList', () => {
  it('dedupes and trims', () => expect(splitList('a, b,,a\n c')).toEqual(['a', 'b', 'c']))
})
