import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { useData } from '@/hooks/useDataset'
import { normalize } from '@/lib/search'

export function TopicsPage() {
  const { data, engine } = useData()
  const [q, setQ] = useState('')
  const roots = useMemo(() => data?.keywords.filter((k) => !k.parents.length) ?? [], [data])
  const crossDept = useMemo(() => {
    if (!data) return new Map<string, number>()
    const fac = new Map(data.faculty.map((f) => [f.id, f.department]))
    const m = new Map<string, Set<string>>()
    for (const r of data.relationships) {
      if (!m.has(r.keyword_id)) m.set(r.keyword_id, new Set())
      m.get(r.keyword_id)!.add(fac.get(r.faculty_id) ?? '')
    }
    return new Map([...m].map(([k, v]) => [k, v.size]))
  }, [data])
  if (!data || !engine) return <div className="container py-16 text-muted-foreground">Loading…</div>
  const match = (id: string) => {
    const k = engine.keyword(id)!
    return !q || [k.label, ...k.aliases].some((t) => normalize(t).includes(normalize(q)))
  }
  const visible = (id: string): boolean => match(id) || (engine.keyword(id)?.children ?? []).some(visible)
  const Node = ({ id, depth }: { id: string; depth: number }) => {
    const k = engine.keyword(id)
    if (!k || !visible(id)) return null
    return (
      <li className={depth ? 'ml-4 border-l pl-3' : ''}>
        <Link to={`/?t=${encodeURIComponent(k.label)}`} className="group flex flex-wrap items-center gap-2 py-1">
          <span className={`${depth ? 'text-sm' : 'font-semibold'} ${k.faculty_count ? 'text-slate-900 group-hover:text-primary group-hover:underline' : 'text-slate-400'}`}>{k.label}</span>
          {k.faculty_count > 0 && <Badge variant="secondary">{k.faculty_count} faculty</Badge>}
          {k.publication_count > 0 && <span className="text-xs text-muted-foreground">{k.publication_count} papers</span>}
          {k.project_count > 0 && <span className="text-xs text-muted-foreground">{k.project_count} projects</span>}
          {(crossDept.get(id) ?? 0) > 1 && <Badge variant="purple">{crossDept.get(id)} departments</Badge>}
        </Link>
        {k.children.length > 0 && (
          <ul>
            {k.children.map((c) => (
              <Node key={c} id={c} depth={depth + 1} />
            ))}
          </ul>
        )}
      </li>
    )
  }
  return (
    <div className="container space-y-6 py-8">
      <div>
        <h1 className="text-2xl font-bold">Research topic explorer</h1>
        <p className="text-sm text-muted-foreground">Normalised research taxonomy with counts of AUST faculty, publications and projects. Purple badges mark cross-department topics.</p>
      </div>
      <Input placeholder="Filter topics…" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-md" aria-label="Filter topics" />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {roots.filter((r) => visible(r.id)).sort((a, b) => b.faculty_count - a.faculty_count).map((r) => (
          <Card key={r.id}>
            <CardContent className="p-4">
              <ul>
                <Node id={r.id} depth={0} />
              </ul>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
