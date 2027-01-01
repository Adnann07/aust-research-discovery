/**
 * Student identification: the ID is validated locally, sent once (HTTPS) to the
 * `track-usage` Supabase Edge Function, which stores only an HMAC hash. Locally we
 * keep the ID for 7 days so students are not asked again on the same device.
 */
export const STORAGE_KEY = 'aust-rd-student'
export const SESSION_DAYS = 7
const DAY_MS = 86_400_000

export interface StudentSession {
  /** null for visitors who chose not to enter an ID. */
  studentId: string | null
  registeredAt: number
  expiresAt: number
  tracked: boolean
}

/** Student IDs are 1-19 digits with no letters or other characters, e.g. 200104123 or 00724105101019. */
export const STUDENT_ID_RE = /^[0-9]{1,19}$/

export function normalizeStudentId(raw: string): string | null {
  const id = raw.trim()
  return STUDENT_ID_RE.test(id) ? id : null
}

export function maskStudentId(id: string) {
  return `${id.slice(0, 2)}.••.••.${id.slice(-3)}`
}

export function getSession(now = Date.now(), storage: Storage = localStorage): StudentSession | null {
  try {
    const raw = storage.getItem(STORAGE_KEY)
    if (!raw) return null
    const s = JSON.parse(raw) as StudentSession
    const validId = s.studentId === null || (typeof s.studentId === 'string' && normalizeStudentId(s.studentId))
    if (!validId || !s.expiresAt || s.expiresAt <= now) {
      storage.removeItem(STORAGE_KEY)
      return null
    }
    return s
  } catch {
    storage.removeItem(STORAGE_KEY)
    return null
  }
}

export function saveSession(studentId: string | null, tracked: boolean, now = Date.now(), storage: Storage = localStorage): StudentSession {
  const s: StudentSession = { studentId, registeredAt: now, expiresAt: now + SESSION_DAYS * DAY_MS, tracked }
  storage.setItem(STORAGE_KEY, JSON.stringify(s))
  return s
}

export function clearSession(storage: Storage = localStorage) {
  storage.removeItem(STORAGE_KEY)
}

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
export const trackingEnabled = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY)

async function callTrack(body: Record<string, unknown>): Promise<boolean> {
  if (!trackingEnabled) return false
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/track-usage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY!, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
      body: JSON.stringify(body),
    })
    return res.ok
  } catch {
    return false
  }
}

export const registerStudent = (studentId: string) => callTrack({ action: 'register', student_id: studentId })

/** Records an anonymous search event (topics only; the student hash links it to the 7-day visit counter). */
export const trackSearch = (studentId: string, topics: string[], mode: string) =>
  callTrack({ action: 'search', student_id: studentId, topics: topics.slice(0, 5).map((t) => t.slice(0, 60)), mode })

export async function fetchAdminStats(adminKey: string): Promise<Record<string, unknown>> {
  if (!trackingEnabled) throw new Error('Supabase is not configured for this deployment')
  const res = await fetch(`${SUPABASE_URL}/functions/v1/track-usage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY!, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
    body: JSON.stringify({ action: 'stats', admin_key: adminKey }),
  })
  if (!res.ok) throw new Error(res.status === 401 ? 'Invalid admin key' : `Request failed (${res.status})`)
  return res.json()
}
