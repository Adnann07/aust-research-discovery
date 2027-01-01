// Supabase Edge Function: privacy-preserving usage tracking.
// Secrets (set with `supabase secrets set`): STUDENT_ID_HASH_SECRET, ADMIN_DASHBOARD_KEY.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected by Supabase and never reach the browser.
import { createClient } from 'npm:@supabase/supabase-js@2'

const ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') ?? '*').split(',').map((s) => s.trim())
const ID_RE = /^\d{1,19}$/
const MAX_SEARCHES_PER_DAY = 300

function cors(origin: string | null) {
  const allow = ALLOWED_ORIGINS.includes('*') ? '*' : origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0]
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
}

async function hmacHex(secret: string, value: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

Deno.serve(async (req) => {
  const headers = { ...cors(req.headers.get('origin')), 'Content-Type': 'application/json' }
  if (req.method === 'OPTIONS') return new Response('ok', { headers })
  if (req.method !== 'POST') return new Response(JSON.stringify({ error: 'method not allowed' }), { status: 405, headers })
  const secret = Deno.env.get('STUDENT_ID_HASH_SECRET')
  if (!secret) return new Response(JSON.stringify({ error: 'not configured' }), { status: 500, headers })
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return new Response(JSON.stringify({ error: 'invalid json' }), { status: 400, headers })
  }

  if (body.action === 'stats') {
    const adminKey = Deno.env.get('ADMIN_DASHBOARD_KEY') ?? ''
    if (!adminKey || typeof body.admin_key !== 'string' || !timingSafeEqual(body.admin_key, adminKey))
      return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers })
    const { data, error } = await db.rpc('usage_summary')
    if (error) return new Response(JSON.stringify({ error: 'query failed' }), { status: 500, headers })
    return new Response(JSON.stringify(data), { headers })
  }

  let studentId = typeof body.student_id === 'string' ? body.student_id.replace(/[\s.\-_/]/g, '') : ''
  if (/^20\d{9}$/.test(studentId)) studentId = studentId.slice(2)
  if (!ID_RE.test(studentId)) return new Response(JSON.stringify({ error: 'invalid student id' }), { status: 400, headers })
  const hash = await hmacHex(secret, studentId)
  const isSearch = body.action === 'search'
  if (body.action !== 'register' && !isSearch) return new Response(JSON.stringify({ error: 'unknown action' }), { status: 400, headers })

  if (isSearch) {
    const { data: today } = await db.from('usage_daily').select('searches').eq('student_hash', hash).eq('day', new Date().toISOString().slice(0, 10)).maybeSingle()
    if ((today?.searches ?? 0) >= MAX_SEARCHES_PER_DAY) return new Response(JSON.stringify({ ok: true, throttled: true }), { headers })
  }
  const { error } = await db.rpc('record_student_activity', { p_hash: hash, p_search: isSearch })
  if (error) return new Response(JSON.stringify({ error: 'write failed' }), { status: 500, headers })
  if (isSearch && Array.isArray(body.topics)) {
    const mode = body.mode === 'AND' ? 'AND' : 'OR'
    const rows = body.topics
      .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      .slice(0, 5)
      .map((t) => ({ topic: t.trim().slice(0, 60), mode }))
    if (rows.length) await db.from('topic_searches').insert(rows)
  }
  return new Response(JSON.stringify({ ok: true }), { headers })
})
