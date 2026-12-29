import { useMemo, useState } from 'react'
import Fuse from 'fuse.js'
import { Search } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { PublicationItem } from '@/components/PublicationItem'
import { TYPE_LABELS } from '@/components/badges'
import { useData } from '@/hooks/useDataset'

const PAGE = 30
const sel = 'h-10 rounded-md border border-input bg-background px-3 text-sm'

export function PublicationsPage() {
  const { data, faculty } = useData()
  const [q, setQ] = useState('')
  const [dept, setDept] = useState('')
  const [type, setType] = useState('')
  const [ver, setVer] = useState('')
  const [year, setYear] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const fuse = useMemo(
    () =>
      data
        ? new Fuse(
            data.publications.map((p) => ({ p, authorsText: p.authors.join(' '), facultyText: p.faculty_ids.map((f) => faculty.get(f)?.name ?? '').join(' ') })),
            { keys: [{ name: 'p.title', weight: 3 }, 'authorsText', 'facultyText', 'p.venue', { name: 'p.abstract', weight: 0.5 }], threshold: 0.3, ignoreLocation: true },
          )
        : null,
    [data, faculty],
  )
  const years = useMemo(() => [...new Set(data?.publications.map((p) => p.year).filter(Boolean) as number[])].sort((a, b) => b - a), [data])
  const list = useMemo(() => {
    if (!data || !fuse) return []
    const base = q.trim().length > 1 ? fuse.search(q.trim()).map((r) => r.item.p) : data.publications
    return base.filter((p) => (!dept || p.departments.includes(dept)) && (!type || p.type === type) && (!ver || p.verification === ver) && (!year || String(p.year) === year))
  }, [data, fuse, q, dept, type, ver, year])
  if (!data) return <div className="container py-16 text-muted-foreground">Loading…</div>
  return (
    <div className="container space-y-6 py-8">
      <div>
        <h1 className="text-2xl font-bold">Publication library</h1>
        <p className="text-sm text-muted-foreground">
          {data.publications.length.toLocaleString()} publications by AUST faculty, from official AUST pages and external metadata. Links point to the original publisher, DOI or
          source page; full texts are not hosted here.
        </p>
      </div>
      <Card>
        <CardContent className="flex flex-wrap gap-3 p-4">
          <div className="relative min-w-[16rem] flex-1">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input className="pl-9" placeholder="Search title, author, venue or abstract" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE) }} aria-label="Search publications" />
          </div>
          <select className={sel} value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Department">
            <option value="">All departments</option>
            {data.departments.filter((d) => d.faculty_count).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <select className={sel} value={type} onChange={(e) => setType(e.target.value)} aria-label="Type">
            <option value="">All types</option>
            {Object.entries(TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className={sel} value={year} onChange={(e) => setYear(e.target.value)} aria-label="Year">
            <option value="">All years</option>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <select className={sel} value={ver} onChange={(e) => setVer(e.target.value)} aria-label="Source">
            <option value="">All sources</option>
            <option value="official">AUST official</option>
            <option value="external">External metadata</option>
            <option value="manual">Manually verified</option>
          </select>
        </CardContent>
      </Card>
      <p className="text-sm text-muted-foreground" data-testid="publication-count">{list.length.toLocaleString()} results</p>
      <Card>
        <CardContent className="p-5">
          <ul>{list.slice(0, limit).map((p) => <PublicationItem key={p.id} p={p} />)}</ul>
          {list.length > limit && (
            <div className="pt-4 text-center">
              <Button variant="outline" onClick={() => setLimit(limit + PAGE)}>Show more</Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
