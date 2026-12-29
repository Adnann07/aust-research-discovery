import { useState, type FormEvent } from 'react'
import { BarChart3, Loader2 } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { fetchAdminStats, trackingEnabled } from '@/lib/student'

interface Stats {
  unique_students_7d?: number
  searches_7d?: number
  active_today?: number
  daily?: { day: string; students: number; searches: number }[]
  top_topics?: { topic: string; count: number }[]
}

export function AdminPage() {
  const [key, setKey] = useState('')
  const [stats, setStats] = useState<Stats | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr(null)
    try {
      setStats((await fetchAdminStats(key)) as Stats)
    } catch (ex) {
      setErr((ex as Error).message)
    }
    setBusy(false)
  }
  return (
    <div className="container max-w-3xl space-y-6 py-8">
      <h1 className="flex items-center gap-2 text-2xl font-bold">
        <BarChart3 /> Usage summary (administrators)
      </h1>
      <p className="text-sm text-muted-foreground">Aggregate counts for the last 7 days only. Individual students are never shown. The admin key is checked server-side and is not stored in this browser.</p>
      {!trackingEnabled && <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">Supabase is not configured for this deployment (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).</p>}
      <form onSubmit={submit} className="flex gap-2">
        <Input type="password" placeholder="Admin key" value={key} onChange={(e) => setKey(e.target.value)} aria-label="Admin key" />
        <Button disabled={!key || busy}>{busy && <Loader2 className="animate-spin" />}View</Button>
      </form>
      {err && <p className="text-sm text-destructive">{err}</p>}
      {stats && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              ['Unique students (7 days)', stats.unique_students_7d],
              ['Searches (7 days)', stats.searches_7d],
              ['Active today', stats.active_today],
            ].map(([l, v]) => (
              <Card key={l as string}>
                <CardContent className="p-4">
                  <p className="text-2xl font-bold">{v ?? 0}</p>
                  <p className="text-xs text-muted-foreground">{l}</p>
                </CardContent>
              </Card>
            ))}
          </div>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Daily activity</CardTitle>
            </CardHeader>
            <CardContent>
              <table className="w-full text-sm">
                <tbody>
                  {(stats.daily ?? []).map((d) => (
                    <tr key={d.day} className="border-t">
                      <td className="py-1">{d.day}</td>
                      <td>{d.students} students</td>
                      <td>{d.searches} searches</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Most searched topics</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2 text-sm">
              {(stats.top_topics ?? []).map((t) => (
                <span key={t.topic} className="rounded-full bg-slate-100 px-3 py-1">
                  {t.topic} · {t.count}
                </span>
              ))}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}
