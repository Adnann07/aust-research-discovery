import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { PenSquare, Search, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/textarea'
import { EmptyState, Notice, PostCard, Spinner } from '@/components/buddy/common'
import { useBuddyAuth } from '@/hooks/useBuddyAuth'
import { useBuddyCategories } from '@/pages/buddy/BuddyLayout'
import { searchPosts, type ResearchPost } from '@/lib/buddy'
import { BUDDY_DEPARTMENTS, COLLAB_STATUSES } from '@/lib/buddyConfig'

const PAGE = 20

export function BuddyFeedPage() {
  const { profile, verified } = useBuddyAuth()
  const { categories } = useBuddyCategories()
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') ?? '')
  const cats = params.getAll('cat')
  const dept = params.get('dept') ?? ''
  const stage = params.get('stage') ?? ''
  const status = params.get('status') ?? ''
  const since = Number(params.get('since') ?? 0)
  const [posts, setPosts] = useState<ResearchPost[] | null>(null)
  const [more, setMore] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(
    async (offset: number) => {
      setError('')
      try {
        const rows = await searchPosts({
          q: params.get('q') ?? '',
          categories: cats,
          departments: dept ? [dept] : [],
          stages: stage ? [stage] : [],
          statuses: status ? [status] : [],
          sinceDays: since || undefined,
          limit: PAGE,
          offset,
        })
        setPosts((prev) => (offset ? [...(prev ?? []), ...rows] : rows))
        setMore(rows.length === PAGE)
      } catch (e) {
        setError((e as Error).message)
        setPosts((prev) => prev ?? [])
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [params.toString()],
  )
  useEffect(() => {
    setPosts(null)
    void load(0)
  }, [load])

  const update = (k: string, v: string | string[]) => {
    const next = new URLSearchParams(params)
    next.delete(k)
    for (const x of Array.isArray(v) ? v : [v]) if (x) next.append(k, x)
    setParams(next, { replace: true })
  }
  const filtersActive = Boolean(params.get('q') || cats.length || dept || stage || status || since)

  return (
    <div className="space-y-5">
      <Card className="border-primary/20 bg-gradient-to-br from-blue-50 to-white">
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-6">
          <div>
            <h1 className="text-xl font-bold">{verified && profile ? `Welcome, ${profile.full_name.split(' ')[0]}` : 'Research Buddy'}</h1>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">
              Find AUST students who share your research interests, or publish an idea and invite collaborators. All discussion is public on each post.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline"><a href="#feed-search"><Users /> Find Research Partners</a></Button>
            <Button asChild><Link to={verified ? '/buddy/new' : '/buddy/auth'} state={{ from: '/buddy/new' }}><PenSquare /> Post a Research Idea</Link></Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
        <aside className="space-y-4" aria-label="Filters">
          <form
            id="feed-search"
            onSubmit={(e) => {
              e.preventDefault()
              update('q', q.trim())
            }}
            className="space-y-1.5"
          >
            <Label htmlFor="buddy-q">Search</Label>
            <div className="flex gap-2">
              <Input id="buddy-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title, keyword, skill…" />
              <Button type="submit" size="icon" aria-label="Search"><Search /></Button>
            </div>
          </form>
          <FilterSelect id="f-dept" label="Department" value={dept} onChange={(v) => update('dept', v)} options={BUDDY_DEPARTMENTS.map((d) => [d, d])} />
          <FilterSelect id="f-status" label="Collaboration status" value={status} onChange={(v) => update('status', v)} options={Object.entries(COLLAB_STATUSES)} />
          <FilterSelect id="f-since" label="Published" value={since ? String(since) : ''} onChange={(v) => update('since', v)} options={[['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 3 months']]} anyLabel="Any time" />
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Categories</legend>
            <div className="max-h-64 space-y-1 overflow-y-auto rounded-md border bg-white p-2">
              {categories.map((c) => (
                <label key={c.slug} className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={cats.includes(c.slug)}
                    onChange={(e) => update('cat', e.target.checked ? [...cats, c.slug] : cats.filter((x) => x !== c.slug))}
                  />
                  {c.name}
                </label>
              ))}
            </div>
          </fieldset>
          {filtersActive && (
            <Button variant="ghost" size="sm" onClick={() => { setQ(''); setParams(new URLSearchParams(), { replace: true }) }}>Clear all filters</Button>
          )}
        </aside>

        <section className="space-y-3" aria-label="Research collaboration posts">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            {params.get('q') ? 'Best matches, then newest' : 'Recent collaboration opportunities'}
          </h2>
          {error && <Notice kind="error">{error}</Notice>}
          {posts === null ? (
            <Spinner label="Loading posts…" />
          ) : posts.length === 0 ? (
            <EmptyState title={filtersActive ? 'No posts match these filters' : 'No research ideas yet'}>
              {filtersActive ? 'Try fewer filters or another keyword.' : <Link className="text-primary underline" to={verified ? '/buddy/new' : '/buddy/auth'} state={{ from: '/buddy/new' }}>Be the first to post a research idea.</Link>}
            </EmptyState>
          ) : (
            <>
              {posts.map((p) => <PostCard key={p.id} post={p} categories={categories} />)}
              {more && <Button variant="outline" className="w-full" onClick={() => void load(posts.length)}>Load more</Button>}
            </>
          )}
        </section>
      </div>
    </div>
  )
}

function FilterSelect({ id, label, value, onChange, options, anyLabel = 'Any' }: { id: string; label: string; value: string; onChange: (v: string) => void; options: [string, string][]; anyLabel?: string }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{anyLabel}</option>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </Select>
    </div>
  )
}
