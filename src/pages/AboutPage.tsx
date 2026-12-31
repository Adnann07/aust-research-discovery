import { AlertTriangle, CheckCircle2, ExternalLink, RefreshCw } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { useData } from '@/hooks/useDataset'
import { formatDate } from '@/lib/utils'

const COUNT_LABELS: Record<string, string> = {
  faculty: 'Faculty members',
  publications: 'Publications',
  airg_projects: 'AIRG projects',
  asrg_projects: 'ASRG projects',
  departments_covered: 'Departments with faculty data',
  research_keywords: 'Research topics in use',
  faculty_with_openalex: 'Faculty linked to OpenAlex',
  publications_official: 'Publications from AUST pages',
  publications_external: 'Publications from external metadata',
}

export function AboutPage() {
  const { data } = useData()
  if (!data) return <div className="container py-16 text-muted-foreground">Loading…</div>
  const m = data.metadata
  return (
    <div className="container max-w-5xl space-y-6 py-8">
      <h1 className="text-2xl font-bold">Data &amp; sources</h1>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <RefreshCw className="h-4 w-4" /> Synchronisation status
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm sm:grid-cols-3">
          <div>
            <p className="text-muted-foreground">Last successful update</p>
            <p className="font-semibold">{formatDate(m.last_successful_sync)}</p>
          </div>
          <div>
            <p className="text-muted-foreground">Status</p>
            <Badge variant={m.status === 'success' ? 'success' : 'warning'}>{m.status.replace('_', ' ')}</Badge>
          </div>
          <div>
            <p className="text-muted-foreground">Changes in last update</p>
            <p>
              {m.changes.new_records} new · {m.changes.modified_records} modified · {m.changes.removed_records} removed
            </p>
          </div>
          <p className="text-muted-foreground sm:col-span-3">
            Data is refreshed weekly by an automated pipeline. If a source is temporarily unavailable or a run fails validation, the last successful dataset is kept.
          </p>
        </CardContent>
      </Card>
      <div className="grid gap-3 sm:grid-cols-3">
        {Object.entries(COUNT_LABELS).map(([k, label]) =>
          m.counts[k] !== undefined ? (
            <Card key={k}>
              <CardContent className="p-4">
                <p className="text-2xl font-bold">{m.counts[k].toLocaleString()}</p>
                <p className="text-xs text-muted-foreground">{label}</p>
              </CardContent>
            </Card>
          ) : null,
        )}
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Departments</CardTitle>
        </CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-1">Department</th>
                <th>Faculty</th>
                <th>Directory</th>
              </tr>
            </thead>
            <tbody>
              {data.departments.map((d) => (
                <tr key={d.id} className="border-t">
                  <td className="py-2">{d.name}</td>
                  <td>{d.faculty_count}</td>
                  <td>
                    {d.directory_urls.map((u) => (
                      <a key={u} href={u} target="_blank" rel="noreferrer" className="mr-2 inline-flex items-center gap-1 text-primary hover:underline">
                        {d.directory_status === 'ok' ? <CheckCircle2 className="h-3 w-3 text-emerald-600" /> : <AlertTriangle className="h-3 w-3 text-amber-600" />}
                        {new URL(u).pathname} <ExternalLink className="h-3 w-3" />
                      </a>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">How data is collected and matched</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-slate-700">
          <p>
            <strong>Official AUST information:</strong> faculty names, designations, emails, research interests, education, achievements and publication lists are taken from each
            department’s public faculty directory and profile pages. AIRG/ASRG projects and grant-linked publications come from the Research and Publication Office pages.
          </p>
          <p>
            <strong>External academic metadata:</strong> OpenAlex and Crossref fill in DOIs, authors and abstracts. Additional papers are linked to a faculty member only when the
            ORCID iD on their AUST profile matches, or when exactly one AUST-affiliated OpenAlex author has the same full name <em>and</em> the paper lists AUST as their
            affiliation. Similar names alone are never used.
          </p>
          <p>
            <strong>Topic matching:</strong> interests, titles, abstracts and project outcomes are mapped to a normalised research taxonomy (with synonyms and parent/child topics).
            Every recommendation lists the evidence that produced it.
          </p>
          {m.limitations.length > 0 && (
            <div className="rounded-md bg-amber-50 p-3 text-amber-900">
              <p className="font-medium">Known limitations</p>
              <ul className="list-disc pl-5">{m.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
            </div>
          )}
          <p className="pt-2">
            Sources:{' '}
            {Object.entries(m.sources).map(([k, v]) => (
              <a key={k} href={v} target="_blank" rel="noreferrer" className="mr-3 text-primary hover:underline">
                {k.replace(/_/g, ' ')}
              </a>
            ))}
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
