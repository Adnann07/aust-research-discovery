import type { User } from '@supabase/supabase-js'

/** Research Buddy settings. The database enforces the same rules (buddy_settings table); these give instant feedback. */
export const BUDDY_EMAIL_DOMAIN = ((import.meta.env.VITE_STUDENT_EMAIL_DOMAIN as string | undefined) || 'aust.edu').toLowerCase()
export const BUDDY_STUDENT_ID_PATTERN = new RegExp((import.meta.env.VITE_STUDENT_ID_PATTERN as string | undefined) || '^([0-9]{9}|[0-9]{11})$')

export const RESEARCH_STAGES: Record<string, string> = {
  exploring: 'Exploring an idea',
  literature_review: 'Literature review',
  dataset_collection: 'Dataset collection',
  methodology: 'Methodology development',
  model_development: 'Model development',
  experimentation: 'Experimentation',
  paper_writing: 'Paper writing',
  existing_project: 'Looking for collaborators for an existing project',
}

export const COLLAB_STATUSES: Record<string, string> = {
  looking: 'Looking for Collaborators',
  ongoing: 'Collaboration Ongoing',
  found: 'Collaborators Found',
  closed: 'Closed',
}

export const SUPERVISOR_STATUSES: Record<string, string> = {
  has_supervisor: 'Already has a supervisor',
  seeking_supervisor: 'Looking for a supervisor',
  no_supervisor: 'No supervisor yet',
}

export const BUDDY_DEPARTMENTS = [
  'Computer Science and Engineering',
  'Electrical and Electronic Engineering',
  'Civil Engineering',
  'Architecture',
  'Mechanical and Production Engineering',
  'Industrial and Production Engineering',
  'Textile Engineering',
  'Arts and Sciences',
  'Business Administration',
  'Education',
]

/** Lower-cases and trims; accepts only addresses whose domain is exactly the configured one. */
export function normalizeInstitutionalEmail(raw: string, domain = BUDDY_EMAIL_DOMAIN): string | null {
  const email = raw.trim().toLowerCase()
  const at = email.lastIndexOf('@')
  if (at <= 0 || email.indexOf('@') !== at) return null
  const local = email.slice(0, at)
  if (email.slice(at + 1) !== domain || !/^[a-z0-9._%+-]+$/.test(local)) return null
  return email
}

export function normalizeBuddyStudentId(raw: string, pattern = BUDDY_STUDENT_ID_PATTERN): string | null {
  const id = raw.replace(/[\s.\-_/]/g, '')
  return pattern.test(id) ? id : null
}

export function splitList(raw: string, max = 15): string[] {
  return Array.from(new Set(raw.split(/[,\n]/).map((s) => s.trim()).filter(Boolean))).slice(0, max)
}

export const BUDDY_UNAUTHORIZED_MESSAGE = `Research Buddy is exclusively available to AUST students. Please sign in using your @${BUDDY_EMAIL_DOMAIN} Google account.`

/**
 * Mirrors the server-side buddy_google_verified() check: the account email is exactly @domain and the user has a Google
 * identity that reports that same address as verified. The database enforces this; the client uses it for messages.
 */
export function isBuddyGoogleVerified(user: Pick<User, 'email' | 'identities' | 'app_metadata'> | null | undefined, domain = BUDDY_EMAIL_DOMAIN): boolean {
  const email = user?.email ? normalizeInstitutionalEmail(user.email, domain) : null
  if (!email) return false
  if (user?.app_metadata?.buddy_admin_verified === true) return true
  return (user?.identities ?? []).some((i) => {
    const d = (i.identity_data ?? {}) as { email?: unknown; email_verified?: unknown; custom_claims?: { hd?: unknown } }
    const hd = typeof d.custom_claims?.hd === 'string' ? d.custom_claims.hd.toLowerCase() : domain
    return i.provider === 'google' && d.email_verified === true && String(d.email ?? '').toLowerCase() === email && hd === domain
  })
}

/** Only same-site Research Buddy paths are allowed as post-sign-in destinations. */
export function safeBuddyReturnPath(path: unknown): string {
  return typeof path === 'string' && /^\/buddy(?:[/?#]|$)/.test(path) ? path : '/buddy'
}

/** True when the access token's `amr` claim shows this session was created by an OAuth (Google) sign-in. */
export function sessionUsedOAuth(accessToken: string | null | undefined): boolean {
  try {
    const part = accessToken?.split('.')[1]
    if (!part) return false
    const claims = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')))
    return Array.isArray(claims.amr) && claims.amr.some((m: { method?: string }) => m?.method === 'oauth')
  } catch {
    return false
  }
}
