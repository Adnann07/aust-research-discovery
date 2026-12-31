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
