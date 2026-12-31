import { useMemo } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Award, BookOpen, ExternalLink, FlaskConical, GraduationCap, Lightbulb, Mail, Tags } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PublicationItem } from '@/components/PublicationItem'
import { ProjectItem } from '@/components/ProjectItem'
import { useData } from '@/hooks/useDataset'
import { formatDate } from '@/lib/utils'

const LINK_LABELS: Record<string, string> = { google_scholar: 'Google Scholar', scopus: 'Scopus', orcid: 'ORCID', researchgate: 'ResearchGate' }

export function FacultyPage() {
  const { id } = useParams()
  const { data, engine, faculty, publications, projects, departments } = useData()
  const f = id ? faculty.get(id) : undefined
  const pubs = useMemo(() => (f ? f.publication_ids.map((p) => publications.get(p)!).filter(Boolean).sort((a, b) => (b.year ?? 0) - (a.year ?? 0)) : []), [f, publications])
  const projs = useMemo(() => (f ? f.project_ids.map((p) => projects.get(p)!).filter(Boolean) : []), [f, projects])
  if (!data) return <div className="container py-16 text-muted-foreground">Loading…</div>
  if (!f)
    return (
      <div className="container py-16 text-center">
        <p className="text-lg">Faculty member not found.</p>
        <Button asChild variant="link">
          <Link to="/">Back to search</Link>
        </Button>
      </div>
    )
  const official = pubs.filter((p) => p.verification !== 'external')
  const external = pubs.filter((p) => p.verification === 'external')
  const links = Object.entries(f.external_profiles ?? {}).filter(([k, v]) => k !== 'other' && typeof v === 'string' && v) as [string, string][]
  return (
    <div className="container space-y-6 py-8">
      <Button variant="ghost" size="sm" onClick={() => history.back()}>
        <ArrowLeft /> Back
      </Button>
      <Card>
        <CardContent className="flex flex-col gap-6 p-6 sm:flex-row">
          {f.photo_url && <img src={f.photo_url} alt={f.name} className="h-32 w-32 rounded-lg border object-cover" onError={(e) => (e.currentTarget.style.display = 'none')} />}
          <div className="flex-1 space-y-2">
            <h1 className="text-2xl font-bold text-slate-900">{f.name}</h1>
            <p className="text-slate-600">
              {f.designation ?? 'Faculty member'} · {departments.get(f.department)?.name ?? f.department}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button asChild size="sm">
                <a href={f.profile_url} target="_blank" rel="noreferrer">
                  Official AUST profile <ExternalLink />
                </a>
              </Button>
              {f.email && (
                <Button asChild size="sm" variant="outline">
                  <a href={`mailto:${f.email}`}>
                    <Mail /> {f.email}
                  </a>
                </Button>
              )}
              {links.map(([k, v]) => (
                <Button key={k} asChild size="sm" variant="outline">
                  <a href={v} target="_blank" rel="noreferrer">
                    {LINK_LABELS[k] ?? k} <ExternalLink />
                  </a>
                </Button>
              ))}
              {f.openalex && (
                <Button asChild size="sm" variant="ghost">
                  <a href={f.openalex.url} target="_blank" rel="noreferrer" title={`Matched by ${f.openalex.match_confidence === 'orcid' ? 'ORCID' : 'exact name + AUST affiliation'}`}>
                    OpenAlex <ExternalLink />
                  </a>
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">Profile data collected {formatDate(f.collected_at)} from aust.edu</p>
          </div>
        </CardContent>
      </Card>
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Lightbulb className="h-4 w-4" /> Research interests
              </CardTitle>
            </CardHeader>
            <CardContent>
              {f.research_interests.length ? (
                <div className="flex flex-wrap gap-2">
                  {f.research_interests.map((r) => (
                    <Link key={r} to={`/?t=${encodeURIComponent(r)}`}>
                      <Badge variant="accent" className="py-1 text-sm hover:underline">
                        {r}
                      </Badge>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No research interests are listed on the official AUST profile.</p>
              )}
            </CardContent>
          </Card>
          <Tabs defaultValue="pubs">
            <TabsList>
              <TabsTrigger value="pubs">
                <BookOpen className="h-4 w-4" /> Publications ({pubs.length})
              </TabsTrigger>
              <TabsTrigger value="projects">
                <FlaskConical className="h-4 w-4" /> AIRG/ASRG ({projs.length})
              </TabsTrigger>
            </TabsList>
            <TabsContent value="pubs">
              <Card>
                <CardContent className="p-5">
                  {official.length > 0 && (
                    <>
                      <p className="text-sm font-semibold">Listed on AUST pages ({official.length})</p>
                      <ul>{official.map((p) => <PublicationItem key={p.id} p={p} showFaculty={false} />)}</ul>
                    </>
                  )}
                  {external.length > 0 && (
                    <>
                      <p className="mt-4 text-sm font-semibold">From external academic metadata ({external.length})</p>
                      <p className="text-xs text-muted-foreground">
                        Linked via OpenAlex using {f.openalex?.match_confidence === 'orcid' ? 'the ORCID iD on the AUST profile' : 'an exact name match with AUST affiliation on the paper'}.
                      </p>
                      <ul>{external.map((p) => <PublicationItem key={p.id} p={p} showFaculty={false} />)}</ul>
                    </>
                  )}
                  {!pubs.length && <p className="text-sm text-muted-foreground">No publications found in public sources.</p>}
                </CardContent>
              </Card>
            </TabsContent>
            <TabsContent value="projects" className="space-y-3">
              {projs.length ? projs.map((p) => <ProjectItem key={p.id} p={p} />) : <p className="text-sm text-muted-foreground">No AIRG/ASRG projects listed.</p>}
            </TabsContent>
          </Tabs>
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Tags className="h-4 w-4" /> Research topics
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-1.5">
              {f.research_keywords.length ? (
                f.research_keywords.map((k) => (
                  <Link key={k} to={`/?t=${encodeURIComponent(engine?.keyword(k)?.label ?? k)}`}>
                    <Badge variant="outline" className="hover:bg-accent">
                      {engine?.keyword(k)?.label ?? k}
                    </Badge>
                  </Link>
                ))
              ) : (
                <p className="text-sm text-muted-foreground">Not enough data to infer topics.</p>
              )}
            </CardContent>
          </Card>
          {f.education.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <GraduationCap className="h-4 w-4" /> Education
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="list-disc space-y-1 pl-4 text-sm text-slate-700">{f.education.map((e, i) => <li key={i}>{e}</li>)}</ul>
              </CardContent>
            </Card>
          )}
          {f.achievements.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Award className="h-4 w-4" /> Achievements
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="list-disc space-y-1 pl-4 text-sm text-slate-700">{f.achievements.slice(0, 15).map((e, i) => <li key={i}>{e}</li>)}</ul>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
