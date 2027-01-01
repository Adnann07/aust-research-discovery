import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Building2, Loader2, Plus, Search, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { FacultyCard } from '@/components/FacultyCard'
import { useData } from '@/hooks/useDataset'
import { useStudent } from '@/hooks/useStudent'
import { DEFAULT_OPTIONS, parseTopics, type SearchMode } from '@/lib/search'
import { trackSearch } from '@/lib/student'
import { cn } from '@/lib/utils'

const EXAMPLES = ['Machine Learning', 'Computer Vision', 'Renewable Energy', 'Structural Engineering', 'Natural Language Processing', 'Sustainable Architecture', 'Textile Engineering', 'Supply Chain']
const PAGE = 15

export function SearchPage() {
  const { data, engine, error } = useData()
  const { session } = useStudent()
  const [params, setParams] = useSearchParams()
  const topics = useMemo(() => params.getAll('t'), [params])
  const mode = (params.get('mode') === 'AND' ? 'AND' : 'OR') as SearchMode
  const depts = useMemo(() => params.getAll('d'), [params])
  const includeRelated = params.get('related') === '1'
  const ev = {
    interests: params.get('ei') !== '0',
    publications: params.get('ep') !== '0',
    projects: params.get('epr') !== '0',
  }
  const [draft, setDraft] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const lastTracked = useRef('')

  const update = (fn: (p: URLSearchParams) => void) => {
    const p = new URLSearchParams(params)
    fn(p)
    setParams(p, { replace: false })
    setLimit(PAGE)
  }
  const setTopics = (list: string[]) =>
    update((p) => {
      p.delete('t')
      ;[...new Set(list.map((t) => t.trim()).filter(Boolean))].forEach((t) => p.append('t', t))
    })
  const addTopics = (raw: string) => {
    const add = parseTopics(raw)
    if (add.length) setTopics([...topics, ...add])
    setDraft('')
  }
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (draft.trim()) addTopics(draft)
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !draft && topics.length) setTopics(topics.slice(0, -1))
  }

  const search = useMemo(() => {
    if (!engine || !topics.length) return null
    return engine.search(topics, { ...DEFAULT_OPTIONS, mode, includeRelated, departments: depts, evidence: ev })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, topics, mode, includeRelated, depts.join(','), ev.interests, ev.publications, ev.projects])

  const related = useMemo(() => (engine && search ? engine.relatedTopics(search.resolved) : []), [engine, search])
  const suggestions = useMemo(() => (engine && draft ? engine.suggest(draft) : []), [engine, draft])
  const deptCounts = useMemo(() => {
    const m = new Map<string, number>()
    search?.results.forEach((r) => m.set(r.faculty.department, (m.get(r.faculty.department) ?? 0) + 1))
    return m
  }, [search])
  // Per-department totals ignore the department filter, so the sidebar numbers stay fixed while ticking boxes.
  const allDeptCounts = useMemo(() => {
    const m = new Map<string, number>()
    if (!engine || !topics.length) return m
    engine
      .search(topics, { ...DEFAULT_OPTIONS, mode, includeRelated, departments: [], evidence: ev })
      .results.forEach((r) => m.set(r.faculty.department, (m.get(r.faculty.department) ?? 0) + 1))
    return m
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, topics, mode, includeRelated, ev.interests, ev.publications, ev.projects])

  useEffect(() => {
    if (!session?.studentId || !topics.length) return
    const key = `${mode}|${topics.join('|')}`
    if (key === lastTracked.current) return
    lastTracked.current = key
    void trackSearch(session.studentId, topics, mode)
  }, [session, topics, mode])

  if (error) return <div className="container py-16 text-center text-destructive">Could not load research data: {error}</div>
  if (!data || !engine)
    return (
      <div className="container flex items-center justify-center gap-2 py-24 text-muted-foreground">
        <Loader2 className="animate-spin" /> Loading AUST research data…
      </div>
    )

  const results = search?.results ?? []
  return (
    <div>
      <section className="border-b bg-gradient-to-b from-blue-50 to-slate-50">
        <div className="container py-10">
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Find AUST faculty by research topic</h1>
          <p className="mt-2 max-w-2xl text-slate-600">
            Search {data.metadata.counts.faculty} faculty members across {data.metadata.counts.departments_covered} departments using their stated research
            interests, {data.metadata.counts.publications.toLocaleString()} publications and {data.metadata.counts.airg_projects + data.metadata.counts.asrg_projects}{' '}
            AIRG/ASRG projects.
          </p>
          <form onSubmit={onSubmit} className="relative mt-6">
            <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-white p-2 shadow-sm focus-within:ring-2 focus-within:ring-ring">
              <Search className="ml-1 h-5 w-5 text-muted-foreground" />
              {topics.map((t) => (
                <Badge key={t} variant="accent" className="gap-1 py-1 text-sm">
                  {t}
                  <button type="button" aria-label={`Remove ${t}`} onClick={() => setTopics(topics.filter((x) => x !== t))}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </Badge>
              ))}
              <Input
                aria-label="Research topic"
                data-testid="topic-input"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={onKey}
                placeholder={topics.length ? 'Add another topic…' : 'e.g. Machine Learning, Renewable Energy (comma separates topics)'}
                className="h-9 min-w-[14rem] flex-1 border-0 px-1 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
              />
              <Button type="submit" disabled={!draft.trim()}>
                <Plus /> Add topic
              </Button>
            </div>
            {suggestions.length > 0 && (
              <div className="absolute z-30 mt-1 w-full max-w-xl rounded-md border bg-white p-1 shadow-lg">
                {suggestions.map((k) => (
                  <button
                    key={k.id}
                    type="button"
                    className="flex w-full items-center justify-between rounded px-3 py-2 text-left text-sm hover:bg-slate-100"
                    onClick={() => addTopics(k.label)}
                  >
                    {k.label}
                    <span className="text-xs text-muted-foreground">{k.faculty_count} faculty</span>
                  </button>
                ))}
              </div>
            )}
          </form>
          <div className="mt-4 flex flex-wrap items-center gap-4 text-sm">
            <div className="flex items-center gap-1 rounded-md border bg-white p-0.5" role="group" aria-label="Match mode">
              {(['OR', 'AND'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  data-testid={`mode-${m}`}
                  onClick={() => update((p) => p.set('mode', m))}
                  className={cn('rounded px-3 py-1 font-medium', mode === m ? 'bg-primary text-primary-foreground' : 'text-slate-600 hover:bg-slate-100')}
                  title={m === 'AND' ? 'Faculty must match every topic' : 'Faculty may match any topic (more matches rank higher)'}
                >
                  {m === 'AND' ? 'Match all (AND)' : 'Match any (OR)'}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2">
              <Checkbox checked={includeRelated} onCheckedChange={(c) => update((p) => (c ? p.set('related', '1') : p.delete('related')))} />
              Include related topics
            </label>
            <span className="text-muted-foreground">Evidence:</span>
            {(
              [
                ['ei', 'interests', 'Interests'],
                ['ep', 'publications', 'Publications'],
                ['epr', 'projects', 'AIRG/ASRG'],
              ] as const
            ).map(([k, key, label]) => (
              <label key={k} className="flex items-center gap-2">
                <Checkbox checked={ev[key]} onCheckedChange={(c) => update((p) => (c ? p.delete(k) : p.set(k, '0')))} />
                {label}
              </label>
            ))}
          </div>
          {!topics.length && (
            <div className="mt-6 flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">Try:</span>
              {EXAMPLES.map((e) => (
                <Button key={e} variant="outline" size="sm" onClick={() => setTopics([e])}>
                  {e}
                </Button>
              ))}
            </div>
          )}
        </div>
      </section>

      {search && (
        <div className="container grid gap-6 py-8 lg:grid-cols-[16rem_1fr]">
          <aside className="space-y-6">
            <Card>
              <CardContent className="space-y-2 p-4">
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <Building2 className="h-4 w-4" /> Departments
                </p>
                {data.departments
                  .filter((d) => d.faculty_count > 0)
                  .map((d) => (
                    <div key={d.id} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        id={`d-${d.id}`}
                        checked={depts.includes(d.id)}
                        onCheckedChange={(c) =>
                          update((p) => {
                            const cur = p.getAll('d').filter((x) => x !== d.id)
                            p.delete('d')
                            ;(c ? [...cur, d.id] : cur).forEach((x) => p.append('d', x))
                          })
                        }
                      />
                      <Label htmlFor={`d-${d.id}`} className="flex-1 font-normal">
                        {d.name}
                      </Label>
                      <span className="text-xs text-muted-foreground" title="Matching faculty">{allDeptCounts.get(d.id) ?? 0}</span>
                    </div>
                  ))}
              </CardContent>
            </Card>
            {related.length > 0 && (
              <Card>
                <CardContent className="space-y-2 p-4">
                  <p className="flex items-center gap-2 text-sm font-semibold">
                    <Sparkles className="h-4 w-4" /> Related topics
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {related.map((k) => (
                      <button key={k.id} onClick={() => setTopics([...topics, k.label])} className="rounded-full border bg-white px-2.5 py-1 text-xs hover:bg-accent" title={`${k.faculty_count} faculty`}>
                        + {k.label}
                      </button>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}
            <Card>
              <CardContent className="space-y-2 p-4 text-xs text-muted-foreground">
                <p className="text-sm font-semibold text-slate-800">How topics were interpreted</p>
                {search.resolved.map((r) => (
                  <div key={r.input}>
                    <span className="font-medium text-slate-700">“{r.input}”</span>{' '}
                    {r.concepts.length
                      ? `→ ${r.concepts
                          .filter((c) => c.matchType !== 'child')
                          .map((c) => c.label + (c.matchType === 'fuzzy' ? ' (similar)' : c.matchType === 'related' ? ' (related)' : ''))
                          .join(', ')}${r.concepts.some((c) => c.matchType === 'child') ? ` + ${r.concepts.filter((c) => c.matchType === 'child').length} subtopics` : ''}`
                      : '→ exact text match only'}
                  </div>
                ))}
              </CardContent>
            </Card>
          </aside>
          <section className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold" data-testid="result-count">
                {results.length} faculty member{results.length === 1 ? '' : 's'} found
                {deptCounts.size > 1 && <span className="font-normal text-muted-foreground"> across {deptCounts.size} departments</span>}
              </h2>
              <span className="text-xs text-muted-foreground">Ranked by stated interests, AIRG/ASRG projects and publications</span>
            </div>
            {results.length === 0 && (
              <Card>
                <CardContent className="p-8 text-center text-muted-foreground">
                  No faculty matched {mode === 'AND' && topics.length > 1 ? 'all of these topics. Try “Match any (OR)” or' : 'this topic. Try'} a broader term or enable related topics.
                </CardContent>
              </Card>
            )}
            {results.slice(0, limit).map((r, i) => (
              <FacultyCard key={r.faculty.id} result={r} rank={i + 1} showPaperCount={ev.publications} />
            ))}
            {results.length > limit && (
              <div className="text-center">
                <Button variant="outline" onClick={() => setLimit(limit + PAGE)}>
                  Show more ({results.length - limit} remaining)
                </Button>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
