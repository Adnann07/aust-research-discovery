import { supabase } from '@/lib/supabase'
import { BUDDY_EMAIL_DOMAIN, safeBuddyReturnPath } from '@/lib/buddyConfig'

export interface StudentProfile {
  id: string
  full_name: string
  department: string
  academic_level: string | null
  bio: string | null
  research_interests: string[]
  technical_skills: string[]
  research_experience: string | null
  topics_to_explore: string[]
  is_suspended: boolean
  is_moderator: boolean
  created_at: string
}

export type AuthorSummary = Pick<StudentProfile, 'id' | 'full_name' | 'department' | 'academic_level'>

export interface ResearchPost {
  id: string
  author_id: string
  title: string
  description: string
  investigation: string | null
  partner_requirements: string | null
  categories: string[]
  keywords: string[]
  methodology: string | null
  required_skills: string[]
  preferred_department: string | null
  collaborators_needed: number | null
  research_stage: string | null
  supervisor_status: string | null
  duration: string | null
  notes: string | null
  collaboration_status: 'looking' | 'ongoing' | 'found' | 'closed'
  interest_count: number
  comment_count: number
  is_removed: boolean
  created_at: string
  updated_at: string
  author?: AuthorSummary | null
}

export type PostInput = Pick<ResearchPost, 'title' | 'description' | 'categories' | 'keywords' | 'required_skills'>

export interface Category {
  id: number
  name: string
  slug: string
  description: string | null
  is_active: boolean
  sort_order: number
}

export interface ResearchComment {
  id: string
  post_id: string
  author_id: string
  parent_comment_id: string | null
  content: string
  is_hidden: boolean
  created_at: string
  updated_at: string
  author?: AuthorSummary | null
}

export interface Interest {
  id: string
  post_id: string
  student_id: string
  note: string | null
  created_at: string
  student?: Pick<StudentProfile, 'id' | 'full_name' | 'department' | 'academic_level' | 'research_interests' | 'technical_skills'> | null
}

export interface InterestReply {
  id: string
  interest_id: string
  author_id: string
  content: string
  created_at: string
  updated_at: string
  author?: AuthorSummary | null
}

export interface Report {
  id: string
  reporter_id: string
  post_id: string | null
  comment_id: string | null
  reason: string
  status: string
  created_at: string
  comment?: { content: string; post_id: string } | null
}

export interface PostFilters {
  q?: string
  categories?: string[]
  departments?: string[]
  stages?: string[]
  statuses?: string[]
  sinceDays?: number
  limit?: number
  offset?: number
}

function db() {
  if (!supabase) throw new Error('Research Buddy is not configured on this deployment.')
  return supabase
}

/** Turns Postgres/PostgREST errors into messages that are safe and useful to show. */
export function friendlyError(err: unknown): string {
  const e = err as { message?: string; code?: string } | null
  if (!e?.message) return 'Something went wrong. Please try again.'
  if (e.code === '23505') return 'That already exists.'
  if (e.code === '42501' || /row-level security|permission denied/i.test(e.message)) return 'You are not allowed to do that.'
  if (e.code === '23514') return 'Some fields are too short or too long. Please check your input.'
  return e.message
}

function check<T>(res: { data: T; error: unknown }): T {
  if (res.error) throw new Error(friendlyError(res.error))
  return res.data
}

async function attachAuthors<T extends { author_id: string; author?: AuthorSummary | null }>(rows: T[]): Promise<T[]> {
  const ids = Array.from(new Set(rows.map((r) => r.author_id)))
  if (!ids.length) return rows
  const authors = check(await db().from('student_profiles').select('id, full_name, department, academic_level').in('id', ids)) as AuthorSummary[]
  const byId = new Map(authors.map((a) => [a.id, a]))
  return rows.map((r) => ({ ...r, author: byId.get(r.author_id) ?? null }))
}

export async function searchPosts(f: PostFilters): Promise<ResearchPost[]> {
  const since = f.sinceDays ? new Date(Date.now() - f.sinceDays * 86400000).toISOString() : null
  const rows = check(
    await db().rpc('search_research_posts', {
      q: f.q?.trim() || null,
      cats: f.categories?.length ? f.categories : null,
      departments: f.departments?.length ? f.departments : null,
      stages: f.stages?.length ? f.stages : null,
      statuses: f.statuses?.length ? f.statuses : null,
      since,
      lim: f.limit ?? 20,
      off: f.offset ?? 0,
    }),
  ) as ResearchPost[]
  return attachAuthors(rows)
}

export async function getPost(id: string): Promise<ResearchPost | null> {
  const row = check(await db().from('research_posts').select('*').eq('id', id).maybeSingle()) as ResearchPost | null
  if (!row) return null
  return (await attachAuthors([row]))[0]
}

export async function myPosts(userId: string): Promise<ResearchPost[]> {
  const rows = check(await db().from('research_posts').select('*').eq('author_id', userId).order('created_at', { ascending: false })) as ResearchPost[]
  return attachAuthors(rows)
}

/** `unavailable` lists post IDs the student is still interested in but can no longer see (e.g. removed by a moderator). */
export async function myInterestedPosts(userId: string): Promise<{ posts: ResearchPost[]; unavailable: string[] }> {
  const ints = check(await db().from('research_interests').select('post_id').eq('student_id', userId).order('created_at', { ascending: false })) as { post_id: string }[]
  if (!ints.length) return { posts: [], unavailable: [] }
  const rows = check(await db().from('research_posts').select('*').in('id', ints.map((i) => i.post_id))) as ResearchPost[]
  const order = new Map(ints.map((i, n) => [i.post_id, n]))
  const seen = new Set(rows.map((r) => r.id))
  return {
    posts: await attachAuthors(rows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))),
    unavailable: ints.map((i) => i.post_id).filter((id) => !seen.has(id)),
  }
}

export async function createPost(input: PostInput): Promise<string> {
  const row = check(await db().from('research_posts').insert(input).select('id').single()) as { id: string }
  return row.id
}

export async function updatePost(id: string, patch: Partial<PostInput> & { collaboration_status?: ResearchPost['collaboration_status'] }) {
  check(await db().from('research_posts').update(patch).eq('id', id).select('id').single())
}

export async function deletePost(id: string) {
  check(await db().from('research_posts').delete().eq('id', id))
}

export async function listCategories(includeInactive = false): Promise<Category[]> {
  let q = db().from('research_categories').select('*').order('sort_order').order('name')
  if (!includeInactive) q = q.eq('is_active', true)
  return check(await q) as Category[]
}

export async function categoryCounts(): Promise<Record<string, number>> {
  const rows = check(await db().from('research_posts').select('categories').eq('is_removed', false).neq('collaboration_status', 'closed')) as { categories: string[] }[]
  const counts: Record<string, number> = {}
  for (const r of rows) for (const c of r.categories) counts[c] = (counts[c] ?? 0) + 1
  return counts
}

export async function saveCategory(cat: Partial<Category> & { name: string; slug: string }) {
  if (cat.id) check(await db().from('research_categories').update({ name: cat.name, slug: cat.slug, description: cat.description ?? null, is_active: cat.is_active ?? true, sort_order: cat.sort_order ?? 50 }).eq('id', cat.id))
  else check(await db().from('research_categories').insert({ name: cat.name, slug: cat.slug, description: cat.description ?? null, sort_order: cat.sort_order ?? 50 }))
}

export async function deleteCategory(id: number) {
  check(await db().from('research_categories').delete().eq('id', id))
}

export async function hasInterest(postId: string, userId: string): Promise<boolean> {
  const rows = check(await db().from('research_interests').select('id').eq('post_id', postId).eq('student_id', userId)) as unknown[]
  return rows.length > 0
}

export async function addInterest(postId: string, note: string) {
  check(await db().from('research_interests').insert({ post_id: postId, note: note.trim() || null }))
}

export async function withdrawInterest(postId: string, userId: string) {
  check(await db().from('research_interests').delete().eq('post_id', postId).eq('student_id', userId))
}

/** Public list of students interested in a post. */
export async function interestedStudents(postId: string): Promise<Interest[]> {
  const rows = check(await db().from('research_interests').select('*').eq('post_id', postId).order('created_at')) as Interest[]
  const ids = rows.map((r) => r.student_id)
  if (!ids.length) return rows
  const people = check(await db().from('student_profiles').select('id, full_name, department, academic_level, research_interests, technical_skills').in('id', ids)) as NonNullable<Interest['student']>[]
  const byId = new Map(people.map((p) => [p.id, p]))
  return rows.map((r) => ({ ...r, student: byId.get(r.student_id) ?? null }))
}

export async function listInterestReplies(interestIds: string[]): Promise<InterestReply[]> {
  if (!interestIds.length) return []
  const rows = check(await db().from('research_interest_replies').select('*').in('interest_id', interestIds).order('created_at')) as InterestReply[]
  return attachAuthors(rows)
}

/** Only the post author and the student who expressed this interest may reply (enforced by RLS). */
export async function addInterestReply(interestId: string, content: string) {
  check(await db().from('research_interest_replies').insert({ interest_id: interestId, content: content.trim() }))
}

export async function deleteInterestReply(id: string) {
  check(await db().from('research_interest_replies').delete().eq('id', id))
}

export async function listComments(postId: string): Promise<ResearchComment[]> {
  const rows = check(await db().from('research_comments').select('*').eq('post_id', postId).order('created_at')) as ResearchComment[]
  return attachAuthors(rows)
}

export async function addComment(postId: string, content: string, parentId: string | null) {
  check(await db().from('research_comments').insert({ post_id: postId, content: content.trim(), parent_comment_id: parentId }))
}

export async function editComment(id: string, content: string) {
  check(await db().from('research_comments').update({ content: content.trim() }).eq('id', id).select('id').single())
}

export async function deleteComment(id: string) {
  check(await db().from('research_comments').delete().eq('id', id))
}

export async function setCommentHidden(id: string, hidden: boolean) {
  check(await db().rpc('set_comment_hidden', { comment: id, hidden }))
}

export async function reportContent(target: { postId?: string; commentId?: string }, reason: string) {
  check(await db().from('content_reports').insert({ post_id: target.postId ?? null, comment_id: target.commentId ?? null, reason: reason.trim() }))
}

/** True when the signed-in moderator has unlocked moderation with the admin password. */
export async function moderationUnlocked(): Promise<boolean> {
  return Boolean(check(await db().rpc('is_moderator')))
}

/** Returns false for a wrong password. */
export async function unlockModeration(password: string): Promise<boolean> {
  return Boolean(check(await db().rpc('unlock_moderation', { password })))
}

/** Rotates the shared admin password used to unlock moderation. Returns false when the current one is wrong. */
export async function changeAdminPassword(current: string, next: string): Promise<boolean> {
  return Boolean(check(await db().rpc('change_admin_password', { current_password: current, new_password: next })))
}

const RETURN_KEY = 'rb-return-to'

/** Starts Google sign-in; Google shows its own account page, so this site never handles a password. */
export async function signInWithGoogle(returnTo: string) {
  sessionStorage.setItem(RETURN_KEY, safeBuddyReturnPath(returnTo))
  const { error } = await db().auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}/buddy/auth`,
      queryParams: { hd: BUDDY_EMAIL_DOMAIN, prompt: 'select_account' },
    },
  })
  if (error) throw new Error(error.message)
}

export function pendingReturnPath(): string | null {
  return sessionStorage.getItem(RETURN_KEY)
}

export function clearReturnPath() {
  sessionStorage.removeItem(RETURN_KEY)
}

/** Creates the profile for a signed-in Google account (checked server-side by complete_buddy_registration). */
export async function completeRegistration(input: { fullName: string; studentId: string; department: string; level: string | null }) {
  check(await db().rpc('complete_buddy_registration', {
    full_name: input.fullName,
    student_id: input.studentId,
    department: input.department,
    academic_level: input.level,
  }))
}

export async function lockModeration() {
  check(await db().rpc('lock_moderation'))
}

export async function listReports(): Promise<Report[]> {
  const reports = check(await db().from('content_reports').select('*').eq('status', 'open').order('created_at', { ascending: false })) as Report[]
  const ids = reports.map((r) => r.comment_id).filter((x): x is string => Boolean(x))
  if (!ids.length) return reports
  const comments = check(await db().from('research_comments').select('id, content, post_id').in('id', ids)) as { id: string; content: string; post_id: string }[]
  const byId = new Map(comments.map((c) => [c.id, c]))
  return reports.map((r) => ({ ...r, comment: r.comment_id ? byId.get(r.comment_id) ?? null : null }))
}

export async function setReportStatus(id: string, status: 'resolved' | 'dismissed') {
  check(await db().rpc('set_report_status', { report: id, new_status: status }))
}

export async function moderatePost(id: string, removed: boolean) {
  check(await db().rpc('moderate_post', { post: id, removed }))
}

export async function setSuspended(studentId: string, suspended: boolean) {
  check(await db().rpc('set_student_suspended', { student: studentId, suspended }))
}

export async function getProfile(id: string): Promise<StudentProfile | null> {
  return check(await db().from('student_profiles').select('*').eq('id', id).maybeSingle()) as StudentProfile | null
}

export async function updateProfile(id: string, patch: Partial<Omit<StudentProfile, 'id' | 'is_suspended' | 'is_moderator' | 'created_at'>>) {
  check(await db().from('student_profiles').update(patch).eq('id', id).select('id').single())
}

/** The owner's private identity row (student ID + email). Never fetched for anyone else. */
export async function getMyPrivate(): Promise<{ student_id: string; institutional_email: string } | null> {
  return check(await db().from('student_private').select('student_id, institutional_email').maybeSingle()) as { student_id: string; institutional_email: string } | null
}

export interface AdminStudent {
  id: string
  full_name: string
  department: string
  institutional_email: string
  student_id: string
  is_moderator: boolean
  is_suspended: boolean
  is_banned: boolean
  is_super_admin: boolean
  created_at: string
}

/** Moderators only: students with their private email and ID, so the right account can be banned. */
export async function listStudentsForAdmin(search: string): Promise<AdminStudent[]> {
  return check(await db().rpc('admin_list_students', { search: search.trim() || null })) as AdminStudent[]
}

/** True when the signed-in, unlocked moderator is the super admin. */
export async function isSuperAdmin(): Promise<boolean> {
  return Boolean(check(await db().rpc('is_super_admin')))
}

/** Permanently bans the student's email and student ID, so they cannot post again or re-register. */
export async function banStudent(id: string, reason: string) {
  check(await db().rpc('ban_student', { student: id, reason: reason.trim() || null }))
}

export async function unbanStudent(id: string) {
  check(await db().rpc('unban_student', { student: id }))
}

/** Super admin only. */
export async function setStudentModerator(id: string, moderator: boolean) {
  check(await db().rpc('set_student_moderator', { student: id, moderator }))
}

export interface DataSyncRun {
  status: string
  conclusion: string | null
  created_at: string
  updated_at: string
  html_url: string
  event: string
}

async function dataSyncRequest(method: 'GET' | 'POST', body?: unknown): Promise<DataSyncRun | null> {
  const { data } = await db().auth.getSession()
  const res = await fetch('/api/data-sync', {
    method,
    headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const payload = (await res.json().catch(() => ({}))) as { run?: DataSyncRun | null; error?: string }
  if (!res.ok) throw new Error(payload.error || `Data sync request failed (${res.status}).`)
  return payload.run ?? null
}

export const getDataSyncStatus = () => dataSyncRequest('GET')
export const startDataSync = (skipEnrichment: boolean) => dataSyncRequest('POST', { skip_enrichment: skipEnrichment })
