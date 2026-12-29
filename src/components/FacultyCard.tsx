import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen, ChevronDown, ChevronUp, ExternalLink, FlaskConical, Lightbulb, Mail } from 'lucide-react'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DeptBadge, VerificationBadge } from '@/components/badges'
import type { Evidence, FacultyResult } from '@/lib/search'
import { useData } from '@/hooks/useDataset'

const KIND_META: Record<Evidence['kind'], { label: string; icon: typeof BookOpen }> = {
  interest: { label: 'Stated research interest', icon: Lightbulb },
  project: { label: 'AIRG/ASRG project title', icon: FlaskConical },
  projectDescription: { label: 'AIRG/ASRG project outcomes', icon: FlaskConical },
  publicationTitle: { label: 'Publication title', icon: BookOpen },
  publicationAbstract: { label: 'Publication abstract', icon: BookOpen },
}

const MATCH_LABEL: Record<Evidence['matchType'], string> = {
  exact: 'exact phrase',
  concept: 'topic match',
  child: 'subtopic',
  fuzzy: 'similar term',
  related: 'related topic',
}

// eslint-disable-next-line react-refresh/only-export-components
export function relevanceLabel(r: number) {
  if (r >= 70) return { text: 'Strong match', cls: 'bg-emerald-600' }
  if (r >= 35) return { text: 'Good match', cls: 'bg-blue-600' }
  return { text: 'Partial match', cls: 'bg-slate-500' }
}

// eslint-disable-next-line react-refresh/only-export-components
export function explain(result: FacultyResult) {
  const parts: string[] = []
  if (result.counts.interests) parts.push(`${result.counts.interests} stated research interest${result.counts.interests > 1 ? 's' : ''}`)
  if (result.counts.projects) parts.push(`${result.counts.projects} AIRG/ASRG project${result.counts.projects > 1 ? 's' : ''}`)
  if (result.counts.publications) parts.push(`${result.counts.publications} publication${result.counts.publications > 1 ? 's' : ''}`)
  return parts.length ? `Supported by ${parts.join(', ')}.` : ''
}

export function FacultyCard({ result, rank }: { result: FacultyResult; rank: number }) {
  const { departments } = useData()
  const [open, setOpen] = useState(false)
  const f = result.faculty
  const rel = relevanceLabel(result.relevance)
  const shown = open ? result.evidence : result.evidence.slice(0, 3)
  const topics = Object.entries(result.topicScores)
  return (
    <Card data-testid="faculty-result" className="overflow-hidden">
      <CardHeader className="flex-row items-start gap-4 space-y-0 pb-3">
        <div className="relative shrink-0">
          {f.photo_url ? (
            <img src={f.photo_url} alt="" loading="lazy" className="h-16 w-16 rounded-md border object-cover" onError={(e) => (e.currentTarget.style.display = 'none')} />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-md bg-slate-100 text-lg font-semibold text-slate-500">{f.name.split(' ').slice(-1)[0][0]}</div>
          )}
          <span className="absolute -left-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">{rank}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link to={`/faculty/${f.id}`} className="text-lg font-semibold text-slate-900 hover:text-primary hover:underline">
              {f.name}
            </Link>
            <DeptBadge code={f.department} name={departments.get(f.department)?.name} />
          </div>
          <p className="text-sm text-muted-foreground">
            {f.designation ?? 'Faculty member'} · {departments.get(f.department)?.name ?? f.department}
          </p>
          <p className="mt-1 text-sm text-slate-700">{explain(result)}</p>
        </div>
        <div className="w-28 shrink-0 text-right">
          <div className="text-2xl font-bold text-slate-900" title="Relevance relative to the top result">
            {result.relevance}
            <span className="text-sm font-medium text-muted-foreground">%</span>
          </div>
          <div className="mt-1 h-1.5 w-full rounded-full bg-slate-200">
            <div className={`h-1.5 rounded-full ${rel.cls}`} style={{ width: `${result.relevance}%` }} />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{rel.text}</p>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {topics.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {topics.map(([t, s]) => (
              <Badge key={t} variant={s > 0 ? 'accent' : 'outline'} className={s > 0 ? '' : 'text-muted-foreground line-through'}>
                {t}
              </Badge>
            ))}
          </div>
        )}
        {f.research_interests.length > 0 && (
          <p className="text-sm">
            <span className="font-medium text-slate-700">Research interests: </span>
            <span className="text-slate-600">{f.research_interests.slice(0, 8).join(' · ')}</span>
          </p>
        )}
        <div className="rounded-md border bg-slate-50 p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Why this match</p>
          <ul className="space-y-2">
            {shown.map((e, i) => {
              const M = KIND_META[e.kind]
              return (
                <li key={i} className="flex gap-2 text-sm" data-testid="evidence-item">
                  <M.icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <div className="min-w-0">
                    <p className="text-slate-800">
                      {e.url ? (
                        <a href={e.url} target="_blank" rel="noreferrer" className="hover:text-primary hover:underline">
                          {e.text}
                        </a>
                      ) : (
                        e.text
                      )}
                      {e.year ? <span className="text-muted-foreground"> ({e.year})</span> : null}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {M.label} · {MATCH_LABEL[e.matchType]} for “{e.topic}”{e.matchedConcept && e.matchType !== 'exact' ? ` via ${e.matchedConcept}` : ''}
                      {e.verification && e.verification !== 'official' ? ' · external metadata' : ''}
                    </p>
                  </div>
                </li>
              )
            })}
          </ul>
          {result.evidence.length > 3 && (
            <Button variant="link" size="sm" className="mt-1 h-auto px-0" onClick={() => setOpen(!open)}>
              {open ? <ChevronUp /> : <ChevronDown />}
              {open ? 'Show less' : `Show all ${result.evidence.length} evidence items`}
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild size="sm">
            <Link to={`/faculty/${f.id}`}>View research profile</Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <a href={f.profile_url} target="_blank" rel="noreferrer">
              Official AUST profile <ExternalLink />
            </a>
          </Button>
          {f.email && (
            <Button asChild size="sm" variant="ghost">
              <a href={`mailto:${f.email}`}>
                <Mail /> {f.email}
              </a>
            </Button>
          )}
          <span className="ml-auto">
            <VerificationBadge v="official" />
          </span>
        </div>
      </CardContent>
    </Card>
  )
}
