import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Notice } from '@/components/buddy/common'
import { useData } from '@/hooks/useDataset'
import { getDataSyncStatus, isSuperAdmin, startDataSync, type DataSyncRun } from '@/lib/buddy'
import { formatDate } from '@/lib/utils'

const running = (r: DataSyncRun | null) => Boolean(r && r.status !== 'completed')

function describe(r: DataSyncRun | null) {
  if (!r) return 'No sync has run yet.'
  const when = new Date(r.created_at).toLocaleString()
  if (running(r)) return `Sync ${r.status === 'queued' ? 'queued' : 'running'} (started ${when}).`
  return `Last sync ${r.conclusion === 'success' ? 'succeeded' : `finished: ${r.conclusion}`} (started ${when}, ${r.event === 'schedule' ? 'weekly schedule' : 'manual'}).`
}

export function DataSyncCard() {
  const { data } = useData()
  const [superAdmin, setSuperAdmin] = useState(false)
  const [run, setRun] = useState<DataSyncRun | null>(null)
  const [skipEnrichment, setSkipEnrichment] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    try {
      setRun(await getDataSyncStatus())
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])

  useEffect(() => {
    isSuperAdmin().then(setSuperAdmin, () => setSuperAdmin(false))
  }, [])
  useEffect(() => {
    if (superAdmin) void refresh()
  }, [superAdmin, refresh])
  useEffect(() => {
    if (!running(run)) return
    const t = window.setInterval(() => void refresh(), 20000)
    return () => window.clearInterval(t)
  }, [run, refresh])

  if (!superAdmin) return null

  const start = async () => {
    if (!window.confirm('Scrape aust.edu now and publish the updated research data? This takes from a few minutes up to about an hour.')) return
    setBusy(true)
    setError('')
    try {
      setRun(await startDataSync(skipEnrichment))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Research data sync</CardTitle></CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p className="text-muted-foreground">
          Data last updated {formatDate(data?.metadata.last_successful_sync)}. The weekly sync still runs every Saturday at 02:00; a manual sync refetches every aust.edu page instead of reusing cached copies.
        </p>
        {error && <Notice kind="error">{error}</Notice>}
        <p>
          {describe(run)}{' '}
          {run && <a className="underline" href={run.html_url} target="_blank" rel="noreferrer">View log</a>}
        </p>
        <label className="flex items-center gap-2 text-muted-foreground">
          <input type="checkbox" checked={skipEnrichment} onChange={(e) => setSkipEnrichment(e.target.checked)} />
          Quick sync: skip OpenAlex / Crossref publication enrichment
        </label>
        <div className="flex gap-2">
          <Button size="sm" onClick={start} disabled={busy || running(run)}>{running(run) ? 'Sync in progress…' : busy ? 'Starting…' : 'Sync AUST data now'}</Button>
          <Button size="sm" variant="outline" onClick={() => void refresh()}>Refresh status</Button>
        </div>
        <p className="text-xs text-muted-foreground">When the sync finishes with changes, the site redeploys automatically with the new data (a couple of minutes).</p>
      </CardContent>
    </Card>
  )
}
