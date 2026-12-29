import { Link } from 'react-router-dom'
import { CalendarDays, ExternalLink, Wallet } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import type { Project } from '@/types/data'

const STATUS: Record<string, string> = {
  within_award_period: 'Within award period',
  award_period_ended: 'Award period ended',
  unknown: 'Status not stated',
}

export function ProjectItem({ p }: { p: Project }) {
  return (
    <Card data-testid="project-item">
      <CardContent className="space-y-2 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={p.grant_type === 'AIRG' ? 'default' : 'purple'}>{p.grant_type}</Badge>
          <span className="font-mono text-xs text-muted-foreground">{p.project_id}</span>
          {p.round_label && <span className="text-xs text-muted-foreground">{p.round_label}</span>}
          <Badge variant={p.status === 'within_award_period' ? 'success' : 'outline'} className="ml-auto">
            {STATUS[p.status] ?? p.status}
          </Badge>
        </div>
        <p className="font-semibold text-slate-900">{p.title}</p>
        <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
          {p.awarded_date && (
            <span className="flex items-center gap-1">
              <CalendarDays className="h-3.5 w-3.5" /> Awarded {p.awarded_date}
            </span>
          )}
          {p.duration && <span>Duration: {p.duration}</span>}
          {p.budget && (
            <span className="flex items-center gap-1">
              <Wallet className="h-3.5 w-3.5" /> {p.budget}
            </span>
          )}
          {p.departments.length > 0 && <span>Departments: {p.departments.join(', ')}</span>}
        </div>
        <ul className="flex flex-wrap gap-1.5">
          {p.investigators.map((i, idx) => (
            <li key={idx}>
              {i.faculty_id ? (
                <Link to={`/faculty/${i.faculty_id}`}>
                  <Badge variant="accent" className="hover:underline">
                    {i.role}: {i.name}
                  </Badge>
                </Link>
              ) : (
                <Badge variant="outline" title={i.affiliation ?? undefined}>
                  {i.role}: {i.name}
                  {!i.is_aust && i.affiliation ? ` (${i.affiliation})` : ''}
                </Badge>
              )}
            </li>
          ))}
        </ul>
        {p.description && (
          <details className="text-sm text-slate-600">
            <summary className="cursor-pointer text-xs text-primary">Expected outcomes</summary>
            <p className="mt-1">{p.description}</p>
          </details>
        )}
        <a href={p.source_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
          Source: AUST Research &amp; Publication Office <ExternalLink className="h-3 w-3" />
        </a>
      </CardContent>
    </Card>
  )
}
