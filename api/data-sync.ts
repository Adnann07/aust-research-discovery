// Vercel serverless function: lets the Research Buddy super admin start the AUST data sync workflow on demand.
// GITHUB_DISPATCH_TOKEN (fine-grained, Actions: read/write on this repo only) stays on the server.

const REPO = process.env.GITHUB_REPOSITORY || 'Adnann07/aust-research-discovery'
const WORKFLOW = 'update-research-data.yml'
const GH = `https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}`

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

async function isSuperAdmin(request: Request): Promise<boolean> {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
  const auth = request.headers.get('authorization') || ''
  if (!url || !key || !/^Bearer \S+$/.test(auth)) return false
  const res = await fetch(`${url}/rest/v1/rpc/is_super_admin`, {
    method: 'POST',
    headers: { apikey: key, Authorization: auth, 'Content-Type': 'application/json' },
    body: '{}',
  })
  return res.ok && (await res.json()) === true
}

function github(path: string, init: RequestInit = {}) {
  return fetch(`${GH}${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${process.env.GITHUB_DISPATCH_TOKEN}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'austify-data-sync',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  })
}

interface Run { status: string; conclusion: string | null; created_at: string; updated_at: string; html_url: string; event: string }

async function latestRun(): Promise<Run | null> {
  const res = await github('/runs?per_page=1')
  if (!res.ok) throw new Error(`GitHub returned ${res.status}`)
  const { workflow_runs } = (await res.json()) as { workflow_runs: Run[] }
  const r = workflow_runs[0]
  return r ? { status: r.status, conclusion: r.conclusion, created_at: r.created_at, updated_at: r.updated_at, html_url: r.html_url, event: r.event } : null
}

async function handle(request: Request, start: boolean): Promise<Response> {
  if (!(await isSuperAdmin(request))) return json({ error: 'Only the super admin can run a data sync. Unlock moderation first.' }, 403)
  if (!process.env.GITHUB_DISPATCH_TOKEN) return json({ error: 'GITHUB_DISPATCH_TOKEN is not configured on this deployment.' }, 503)
  try {
    if (start) {
      const current = await latestRun()
      if (current && current.status !== 'completed') return json({ error: 'A data sync is already running.', run: current }, 409)
      const body = (await request.json().catch(() => ({}))) as { skip_enrichment?: unknown }
      const res = await github('/dispatches', {
        method: 'POST',
        body: JSON.stringify({ ref: 'main', inputs: { skip_enrichment: body.skip_enrichment === true } }),
      })
      if (res.status !== 204) return json({ error: `GitHub refused to start the sync (${res.status}).` }, 502)
      const now = new Date().toISOString()
      const queued: Run = { status: 'queued', conclusion: null, created_at: now, updated_at: now, html_url: `https://github.com/${REPO}/actions/workflows/${WORKFLOW}`, event: 'workflow_dispatch' }
      return json({ run: queued })
    }
    return json({ run: await latestRun() })
  } catch (e) {
    return json({ error: (e as Error).message }, 502)
  }
}

export function GET(request: Request) {
  return handle(request, false)
}

export function POST(request: Request) {
  return handle(request, true)
}
