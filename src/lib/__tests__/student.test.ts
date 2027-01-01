import { describe, expect, it } from 'vitest'
import { clearSession, getSession, maskStudentId, normalizeStudentId, saveSession, SESSION_DAYS } from '../student'

class MemStorage {
  m = new Map<string, string>()
  get length() { return this.m.size }
  clear() { this.m.clear() }
  getItem(k: string) { return this.m.get(k) ?? null }
  key(i: number) { return [...this.m.keys()][i] ?? null }
  removeItem(k: string) { this.m.delete(k) }
  setItem(k: string, v: string) { this.m.set(k, v) }
}

describe('student identification', () => {
  it('accepts 1-19 digits only', () => {
    expect(normalizeStudentId('200104123')).toBe('200104123')
    expect(normalizeStudentId(' 00724105101019 ')).toBe('00724105101019')
    expect(normalizeStudentId('1234567890123456789')).toBe('1234567890123456789')
    expect(normalizeStudentId('12345678901234567890')).toBeNull()
    expect(normalizeStudentId('20.01.04.123')).toBeNull()
    expect(normalizeStudentId('2001O4123')).toBeNull()
    expect(normalizeStudentId('abc')).toBeNull()
    expect(normalizeStudentId('')).toBeNull()
  })
  it('masks ID for display', () => {
    expect(maskStudentId('200104123')).not.toContain('0104')
  })
  it('remembers the ID for seven days then expires', () => {
    const s = new MemStorage() as unknown as Storage
    const t0 = 1_700_000_000_000
    expect(getSession(t0, s)).toBeNull()
    saveSession('200104123', true, t0, s)
    expect(getSession(t0 + 1000, s)?.studentId).toBe('200104123')
    expect(getSession(t0 + (SESSION_DAYS - 0.01) * 86_400_000, s)).not.toBeNull()
    expect(getSession(t0 + SESSION_DAYS * 86_400_000 + 1, s)).toBeNull()
    expect(s.getItem('aust-rd-student')).toBeNull()
  })
  it('re-registering the same ID refreshes, clearing forgets', () => {
    const s = new MemStorage() as unknown as Storage
    saveSession('200104123', false, 0, s)
    saveSession('200104123', false, 5 * 86_400_000, s)
    expect(getSession(10 * 86_400_000, s)).not.toBeNull()
    clearSession(s)
    expect(getSession(10 * 86_400_000, s)).toBeNull()
  })
  it('remembers visitors without an ID', () => {
    const s = new MemStorage() as unknown as Storage
    saveSession(null, false, 0, s)
    expect(getSession(1000, s)).toMatchObject({ studentId: null, tracked: false })
    s.setItem('aust-rd-student', JSON.stringify({ studentId: 'abc', registeredAt: 0, expiresAt: 10_000, tracked: false }))
    expect(getSession(1000, s)).toBeNull()
  })
  it('discards corrupted storage', () => {
    const s = new MemStorage() as unknown as Storage
    s.setItem('aust-rd-student', '{bad')
    expect(getSession(0, s)).toBeNull()
  })
})
