// Integration test for Research Buddy auth rules and row-level security against a real Supabase project.
// Usage: SUPABASE_URL=... SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... BUDDY_EMAIL_DOMAIN=aust.edu node scripts/test-buddy-rls.mjs
// Creates throwaway accounts (rls-test-*@domain) and deletes them, with all their content, at the end.
import { createClient } from '@supabase/supabase-js'

const URL = process.env.SUPABASE_URL
const ANON = process.env.SUPABASE_ANON_KEY
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY
const DOMAIN = process.env.BUDDY_EMAIL_DOMAIN || 'aust.edu'
if (!URL || !ANON || !SERVICE) throw new Error('Set SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY')

// Realtime is unused; a stub transport avoids needing the ws package on Node < 22.
const realtime = { transport: globalThis.WebSocket ?? class {} }
const admin = createClient(URL, SERVICE, { auth: { persistSession: false }, realtime })
const opts = { auth: { persistSession: false, autoRefreshToken: false }, realtime }
const run = Date.now().toString().slice(-6)
let failures = 0
const created = []

function ok(cond, name, detail = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && detail ? `  -> ${detail}` : ''}`)
  if (!cond) failures++
}
const denied = (res) => Boolean(res.error) || (Array.isArray(res.data) && res.data.length === 0) || res.data === null

async function makeUser(tag, sid, meta = true) {
  const email = `rls-test-${tag}-${run}@${DOMAIN}`
  const { data, error } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    // Stands in for a linked Google identity, which the admin API cannot create.
    app_metadata: { buddy_admin_verified: true },
    user_metadata: meta ? { full_name: `RLS Test ${tag}`, student_id: sid, department: 'Computer Science and Engineering' } : {},
  })
  if (error) throw new Error(`createUser ${tag}: ${error.message}`)
  created.push(data.user.id)
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  if (link.error) throw new Error(`generateLink ${tag}: ${link.error.message}`)
  const client = createClient(URL, ANON, opts)
  const v = await client.auth.verifyOtp({ email, token: link.data.properties.email_otp, type: 'email' })
  if (v.error) throw new Error(`verifyOtp ${tag}: ${v.error.message}`)
  return { id: data.user.id, email, client }
}

const sidBase = `9${run.slice(-5)}`
const post = (title) => ({
  title,
  description: 'An exploratory study of low-resource Bangla text classification with transformers.',
  investigation: 'Whether small multilingual models generalize to Bangla news.',
  partner_requirements: 'Someone comfortable with Python and PyTorch.',
  categories: ['nlp', 'ai-ml'],
  keywords: ['bangla', 'transformers'],
  required_skills: ['python'],
})

try {
  // --- Sign-up rules: only Google accounts on the domain (before-user-created hook) ------------------
  const anon = createClient(URL, ANON, opts)
  for (const email of ['someone@gmail.com', `x@not${DOMAIN}`, `x@${DOMAIN}.evil.com`, `rls-test-otp-${run}@${DOMAIN}`]) {
    const r = await anon.auth.signInWithOtp({ email })
    ok(Boolean(r.error) && /exclusively available to AUST students/i.test(r.error.message), `email sign-up rejected for ${email}`, r.error?.message)
  }
  const pw = await anon.auth.signUp({ email: `rls-test-pw-${run}@${DOMAIN}`, password: `Pw-${run}-not-real` })
  ok(Boolean(pw.error), 'email + password sign-up rejected', pw.error?.message)
  const outsider = await admin.auth.admin.createUser({ email: `rls-test-outsider-${run}@gmail.com`, email_confirm: true })
  if (outsider.data?.user) created.push(outsider.data.user.id)
  ok(Boolean(outsider.error), 'no auth user can be created outside the domain, even by the admin API', outsider.error?.message)

  const A = await makeUser('a', `${sidBase}001`)
  const B = await makeUser('b', `${sidBase}002`)
  const C = await makeUser('c', `${sidBase}003`)
  const M = await makeUser('m', `${sidBase}004`)
  const N = await makeUser('noprofile', null, false)
  await admin.from('student_profiles').update({ is_moderator: true }).eq('id', M.id)
  ok(Boolean((await M.client.rpc('moderate_post', { post: '00000000-0000-0000-0000-000000000000', removed: true })).error), 'moderator flag alone (not unlocked) grants nothing')
  ok((await M.client.rpc('unlock_moderation', { password: 'definitely-wrong' })).data === null, 'wrong admin password does not unlock')
  ok(Boolean((await B.client.rpc('unlock_moderation', { password: 'x' })).error), 'non-moderators cannot try the admin password')
  await admin.from('moderator_unlocks').update({ unlocked_until: new Date(Date.now() + 3600e3).toISOString() }).eq('id', M.id)

  // --- Completing registration after Google sign-in ---------------------------------------------
  const reg = (client, student_id) =>
    client.rpc('complete_buddy_registration', { full_name: 'X Y', student_id, department: 'Computer Science and Engineering' })
  ok(/already registered/i.test((await reg(A.client, `${sidBase}005`)).error?.message ?? ''), 'a registered student cannot register twice')
  const unverified = await admin.auth.admin.createUser({ email: `rls-test-nogoogle-${run}@${DOMAIN}`, email_confirm: true })
  if (unverified.error) throw new Error(`createUser nogoogle: ${unverified.error.message}`)
  created.push(unverified.data.user.id)
  const ulink = await admin.auth.admin.generateLink({ type: 'magiclink', email: unverified.data.user.email })
  const U = createClient(URL, ANON, opts)
  await U.auth.verifyOtp({ email: unverified.data.user.email, token: ulink.data.properties.email_otp, type: 'email' })
  ok(/exclusively available to AUST students/i.test((await reg(U, `${sidBase}006`)).error?.message ?? ''), 'registration needs a verified Google identity')
  ok(Boolean((await U.from('research_posts').insert(post(`No Google ${run}`))).error), 'an account without Google verification cannot post')
  await admin.auth.admin.updateUserById(unverified.data.user.id, { app_metadata: { buddy_admin_verified: true } })
  ok(/already registered/i.test((await reg(U, `${sidBase}001`)).error?.message ?? ''), 'registration rejected for an already-used student ID')
  ok(/already registered/i.test((await reg(U, `20${sidBase}001`)).error?.message ?? ''), 'registration rejected for the 11-digit form of an already-used 9-digit ID')
  ok(/valid AUST student ID/i.test((await reg(U, '12ab')).error?.message ?? ''), 'registration rejected for a malformed student ID')
  ok(!(await reg(U, `${sidBase}006`)).error, 'a verified account can complete registration')
  const dupEmail = await admin.auth.admin.createUser({ email: A.email, email_confirm: true, user_metadata: { full_name: 'Dup', student_id: `${sidBase}009`, department: 'CSE' } })
  ok(Boolean(dupEmail.error), 'second account with the same email is rejected', dupEmail.error?.message)

  // --- Anonymous access ---------------------------------------------------------------------------
  for (const t of ['student_profiles', 'student_private', 'content_reports']) {
    ok(denied(await anon.from(t).select('*').limit(1)), `anonymous cannot read ${t}`)
  }
  ok(!(await anon.rpc('search_research_posts', {})).error, 'anonymous can search public posts')
  ok(!(await anon.from('research_categories').select('slug').limit(1)).error, 'anonymous can list categories')
  ok(Boolean((await anon.from('research_posts').insert(post('Anonymous post attempt'))).error), 'anonymous cannot create posts')

  // --- Posts --------------------------------------------------------------------------------------
  const created1 = await A.client.from('research_posts').insert(post(`Bangla NLP collaboration ${run}`)).select().single()
  ok(!created1.error && created1.data.author_id === A.id, 'verified student can publish a post', created1.error?.message)
  const pid = created1.data?.id
  ok((await anon.from('research_posts').select('id').eq('id', pid)).data?.length === 1, 'anonymous can read a published post')
  ok((await anon.from('student_profiles').select('full_name, department').eq('id', A.id)).data?.length === 1, 'anonymous sees author name and department')
  ok(Boolean((await anon.from('student_profiles').select('bio').eq('id', A.id)).error), 'anonymous cannot read profile details beyond name/department')
  ok(Boolean((await anon.from('research_comments').insert({ post_id: pid, content: 'anon comment' })).error), 'anonymous cannot comment')
  ok(Boolean((await anon.from('research_interests').insert({ post_id: pid })).error), 'anonymous cannot express interest')
  ok(Boolean((await anon.from('content_reports').insert({ post_id: pid, reason: 'anon report' })).error), 'anonymous cannot report')
  const minimal = await A.client.from('research_posts').insert({ title: `Quick idea ${run}`, description: 'Looking for someone to explore Bangla speech data with.' }).select('id').single()
  ok(!minimal.error, 'a post needs only a title and description', minimal.error?.message)
  ok(Boolean((await B.client.from('research_posts').insert({ ...post(`Impersonation ${run}`), author_id: A.id })).error), 'cannot publish as another student')
  ok(denied(await B.client.from('research_posts').update({ title: 'Hijacked title here' }).eq('id', pid).select()), 'cannot edit another student’s post')
  await B.client.from('research_posts').delete().eq('id', pid)
  ok((await admin.from('research_posts').select('id').eq('id', pid)).data.length === 1, 'cannot delete another student’s post')
  ok(Boolean((await A.client.from('research_posts').update({ is_removed: true }).eq('id', pid)).error), 'author cannot set moderator-only fields')
  ok(!(await A.client.from('research_posts').update({ collaboration_status: 'ongoing' }).eq('id', pid).select().single()).error, 'author can change collaboration status')
  ok(Boolean((await A.client.from('research_posts').insert(post(`Bangla NLP collaboration ${run}`))).error), 'repeated identical post is rejected')
  ok(Boolean((await A.client.from('research_posts').insert({ ...post(`Bad category ${run}`), categories: ['not-a-category'] })).error), 'unknown category is rejected')
  const search = await B.client.rpc('search_research_posts', { q: 'Bangla transformers' })
  ok(!search.error && search.data.some((p) => p.id === pid), 'search finds the post by keywords', search.error?.message)
  const kw = await B.client.rpc('search_research_posts', { q: 'pytho', cats: ['nlp'] })
  ok(!kw.error && kw.data.some((p) => p.id === pid), 'partial skill match with category filter works', kw.error?.message)
  ok(Boolean((await N.client.from('research_posts').insert(post(`Unverified post ${run}`))).error), 'authenticated user without a verified student profile cannot post')

  // --- Privacy ------------------------------------------------------------------------------------
  const priv = await B.client.from('student_private').select('*')
  ok(!priv.error && priv.data.length === 1 && priv.data[0].id === B.id, 'students see only their own student ID/email')
  const prof = await B.client.from('student_profiles').select('*').eq('id', A.id).single()
  ok(!prof.error && !('student_id' in prof.data) && !('institutional_email' in prof.data), 'public profile has no student ID or email')
  ok(denied(await B.client.from('student_profiles').update({ full_name: 'Hacked Name' }).eq('id', A.id).select()), 'cannot edit another student’s profile')
  ok(Boolean((await B.client.from('student_profiles').update({ is_moderator: true }).eq('id', B.id)).error), 'cannot make yourself a moderator')
  ok(Boolean((await B.client.from('student_private').update({ student_id: '000000000' }).eq('id', B.id)).error), 'cannot change your registered student ID')

  // --- Interests ----------------------------------------------------------------------------------
  ok(!(await B.client.from('research_interests').insert({ post_id: pid, note: 'I know PyTorch' })).error, 'student can express interest')
  ok(Boolean((await B.client.from('research_interests').insert({ post_id: pid })).error), 'duplicate interest is rejected')
  ok(Boolean((await A.client.from('research_interests').insert({ post_id: pid })).error), 'author cannot express interest in own post')
  ok((await A.client.from('research_interests').select('*').eq('post_id', pid)).data?.length === 1, 'post author sees who is interested')
  ok((await C.client.from('research_interests').select('*').eq('post_id', pid)).data?.length === 1, 'other students see who is interested')
  ok((await anon.from('research_interests').select('*').eq('post_id', pid)).data?.length === 1, 'anonymous visitors see who is interested')
  ok((await anon.from('student_profiles').select('full_name, research_interests, technical_skills').eq('id', B.id)).data?.length === 1, 'anonymous sees interested student name and skills')
  const iid = (await admin.from('research_interests').select('id').eq('post_id', pid).eq('student_id', B.id).single()).data.id
  const ir1 = await A.client.from('research_interest_replies').insert({ interest_id: iid, content: 'Great, can you share past work?' }).select().single()
  ok(!ir1.error, 'post author can reply in an interest thread', ir1.error?.message)
  ok(!(await B.client.from('research_interest_replies').insert({ interest_id: iid, content: 'Sure, here is my GitHub.' })).error, 'interested student can reply in their thread')
  ok(Boolean((await C.client.from('research_interest_replies').insert({ interest_id: iid, content: 'Can I join too?' })).error), 'other students cannot reply in an interest thread')
  ok(Boolean((await anon.from('research_interest_replies').insert({ interest_id: iid, content: 'anon reply' })).error), 'anonymous cannot reply in an interest thread')
  ok((await anon.from('research_interest_replies').select('id').eq('interest_id', iid)).data?.length === 2, 'interest threads are public')
  ok(denied(await C.client.from('research_interest_replies').update({ content: 'edited by C' }).eq('id', ir1.data.id).select()), 'cannot edit another student’s reply')
  ok((await admin.from('research_posts').select('interest_count').eq('id', pid).single()).data.interest_count === 1, 'interest count updated')

  // --- Comments -----------------------------------------------------------------------------------
  const c1 = await B.client.from('research_comments').insert({ post_id: pid, content: 'Which dataset are you planning to use?' }).select().single()
  ok(!c1.error, 'student can comment', c1.error?.message)
  ok(Boolean((await B.client.from('research_comments').insert({ post_id: pid, content: 'Which dataset are you planning to use?' })).error), 'duplicate comment is rejected')
  const r1 = await A.client.from('research_comments').insert({ post_id: pid, parent_comment_id: c1.data.id, content: 'BanglaNews, publicly available.' }).select().single()
  ok(!r1.error, 'author can reply publicly', r1.error?.message)
  ok(Boolean((await C.client.from('research_comments').insert({ post_id: pid, parent_comment_id: r1.data.id, content: 'Nested too deep' })).error), 'replies are limited to one level')
  ok(Boolean((await C.client.from('research_comments').insert({ post_id: pid, author_id: B.id, content: 'Impersonated comment' })).error), 'cannot comment as another student')
  ok(denied(await C.client.from('research_comments').update({ content: 'edited by C' }).eq('id', c1.data.id).select()), 'cannot edit another student’s comment')
  ok(Boolean((await C.client.rpc('set_comment_hidden', { comment: c1.data.id, hidden: true })).error), 'non-author cannot hide comments')
  ok(!(await A.client.rpc('set_comment_hidden', { comment: c1.data.id, hidden: true })).error, 'post author can hide a comment')
  ok(denied(await C.client.from('research_comments').select('id').eq('id', c1.data.id)), 'hidden comment is invisible to other students')
  ok((await B.client.from('research_comments').select('id').eq('id', c1.data.id)).data?.length === 1, 'commenter still sees own hidden comment')

  // --- Reports, moderation, categories ------------------------------------------------------------
  ok(!(await C.client.from('content_reports').insert({ post_id: pid, reason: 'Testing the report flow' })).error, 'student can report a post')
  ok(denied(await B.client.from('content_reports').select('*').eq('post_id', pid)), 'reports are not visible to other students')
  ok((await M.client.from('content_reports').select('*').eq('post_id', pid)).data?.length === 1, 'moderator sees reports')
  ok(Boolean((await B.client.from('research_categories').insert({ name: 'Hacker category', slug: `hack-${run}` })).error), 'students cannot add categories')
  ok(Boolean((await B.client.rpc('moderate_post', { post: pid, removed: true })).error), 'students cannot remove posts')
  ok(!(await M.client.rpc('moderate_post', { post: pid, removed: true })).error, 'moderator can remove a post')
  ok(denied(await C.client.from('research_posts').select('id').eq('id', pid)), 'removed post is hidden from students')
  ok(!(await M.client.rpc('set_student_suspended', { student: C.id, suspended: true })).error, 'moderator can suspend a student')
  ok(Boolean((await C.client.from('research_comments').insert({ post_id: pid, content: `Suspended comment ${run}` })).error), 'suspended student cannot comment')

  // --- Rate limit ---------------------------------------------------------------------------------
  let limited = false
  for (let i = 0; i < 6 && !limited; i++) {
    const r = await B.client.from('research_posts').insert(post(`Rate limit check ${run} number ${i}`))
    limited = Boolean(r.error && /limit/i.test(r.error.message))
  }
  ok(limited, 'post creation is rate limited')
} catch (e) {
  failures++
  console.error('ERROR', e)
} finally {
  for (const id of created) await admin.auth.admin.deleteUser(id)
  console.log(`\nCleaned up ${created.length} test accounts. ${failures ? `${failures} FAILED` : 'All checks passed.'}`)
  process.exit(failures ? 1 : 0)
}
