import { useMemo, useState } from 'react'
import Fuse from 'fuse.js'
import { Search } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { ProjectItem } from '@/components/ProjectItem'
import { useData } from '@/hooks/useDataset'

const sel = 'h-10 rounded-md border border-input bg-background px-3 text-sm'

export function ProjectsPage() {
  const { data } = useData()
  const [q, setQ] = useState('')
  const [grant, setGrant] = useState('')
  const [dept, setDept] = useState('')
  const [year, setYear] = useState('')
  const [status, setStatus] = useState('')
  const fuse = useMemo(
    () => (data ? new Fuse(data.projects, { keys: [{ name: 'title', weight: 3 }, 'project_id', 'investigators.name', 'description'], threshold: 0.3, ignoreLocation: true }) : null),
    [data],
  )
  const years = useMemo(() => [...new Set(data?.projects.map((p) => p.year).filter(Boolean) as number[])].sort((a, b) => b - a), [data])
  const depts = useMemo(() => [...new Set(data?.projects.flatMap((p) => p.departments))].sort(), [data])
  const list = useMemo(() => {
    if (!data || !fuse) return []
    const base = q.trim().length > 1 ? fuse.search(q.trim()).map((r) => r.item) : data.projects
    return base.filter((p) => (!grant || p.grant_type === grant) && (!dept || p.departments.includes(dept)) && (!year || String(p.year) === year) && (!status || p.status === status))
  }, [data, fuse, q, grant, dept, year, status])
  if (!data) return <div className="container py-16 text-muted-foreground">Loading…</div>
  return (
    <div className="container space-y-6 py-8">
      <div>
        <h1 className="text-2xl font-bold">AIRG &amp; ASRG research projects</h1>
        <p className="text-sm text-muted-foreground">
          Institutional research grants listed by the AUST Research and Publication Office (AIRG: AUST Internal Research Grant, ASRG: AUST Student Research Grant). Status is shown
          only when it can be derived from the stated award date and duration.
        </p>
      </div>
      <Card>
        <CardContent className="flex flex-wrap gap-3 p-4">
          <div className="relative min-w-[16rem] flex-1">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input className="pl-9" placeholder="Search title, project ID, investigator or outcomes" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search projects" />
          </div>
          <select className={sel} value={grant} onChange={(e) => setGrant(e.target.value)} aria-label="Grant type">
            <option value="">AIRG + ASRG</option>
            <option value="AIRG">AIRG</option>
            <option value="ASRG">ASRG</option>
          </select>
          <select className={sel} value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Department">
            <option value="">All departments</option>
            {depts.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
          <select className={sel} value={year} onChange={(e) => setYear(e.target.value)} aria-label="Year">
            <option value="">All years</option>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <select className={sel} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            <option value="">Any status</option>
            <option value="within_award_period">Within award period</option>
            <option value="award_period_ended">Award period ended</option>
            <option value="unknown">Not stated</option>
          </select>
        </CardContent>
      </Card>
      <p className="text-sm text-muted-foreground" data-testid="project-count">{list.length} projects</p>
      <div className="grid gap-4 md:grid-cols-2">{list.map((p) => <ProjectItem key={p.id} p={p} />)}</div>
    </div>
  )
}
