import { Link } from 'react-router-dom'
import { ExternalLink } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { TYPE_LABELS, VerificationBadge } from '@/components/badges'
import { useData } from '@/hooks/useDataset'
import type { Publication } from '@/types/data'

export function PublicationItem({ p, showFaculty = true }: { p: Publication; showFaculty?: boolean }) {
  const { faculty } = useData()
  return (
    <li className="space-y-1 border-b py-3 last:border-0" data-testid="publication-item">
      <div className="flex flex-wrap items-start gap-2">
        <p className="flex-1 font-medium text-slate-900">
          {p.url ? (
            <a href={p.url} target="_blank" rel="noreferrer" className="hover:text-primary hover:underline">
              {p.title} <ExternalLink className="inline h-3 w-3" />
            </a>
          ) : (
            p.title
          )}
        </p>
        <VerificationBadge v={p.verification} />
      </div>
      <p className="text-sm text-muted-foreground">
        {[p.year, p.venue, TYPE_LABELS[p.type] ?? p.type].filter(Boolean).join(' · ')}
        {p.doi && (
          <>
            {' · '}DOI{' '}
            <a className="underline" href={`https://doi.org/${p.doi}`} target="_blank" rel="noreferrer">
              {p.doi}
            </a>
          </>
        )}
      </p>
      {p.authors.length > 0 && <p className="line-clamp-1 text-xs text-slate-500">{p.authors.join(', ')}</p>}
      <div className="flex flex-wrap gap-1.5 pt-1">
        {showFaculty &&
          p.faculty_ids.map((id) => {
            const f = faculty.get(id)
            return f ? (
              <Link key={id} to={`/faculty/${id}`}>
                <Badge variant="outline" className="hover:bg-accent">
                  {f.name} · {f.department}
                </Badge>
              </Link>
            ) : null
          })}
        {p.project_ids.map((id) => (
          <Badge key={id} variant="accent">
            Grant {id}
          </Badge>
        ))}
      </div>
      {p.abstract && (
        <details className="text-sm text-slate-600">
          <summary className="cursor-pointer text-xs text-primary">Abstract{p.abstract_source ? ` (via ${p.abstract_source})` : ''}</summary>
          <p className="mt-1">{p.abstract}</p>
        </details>
      )}
    </li>
  )
}
