import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { EmptyState, Notice, Spinner } from '@/components/buddy/common'
import { useBuddyAuth } from '@/hooks/useBuddyAuth'
import { useBuddyCategories } from '@/pages/buddy/BuddyLayout'
import { deleteCategory, listCategories, listReports, lockModeration, saveCategory, setReportStatus, unlockModeration, type Category, type Report } from '@/lib/buddy'
import { formatDate } from '@/lib/utils'
import { AdminPasswordCard } from '@/components/buddy/AdminPasswordCard'
import { MembersCard } from '@/components/buddy/MembersCard'
import { DataSyncCard } from '@/components/buddy/DataSyncCard'

export function BuddyModerationPage() {
  const { profile, modUnlocked, refreshModeration } = useBuddyAuth()
  const { reload } = useBuddyCategories()
  const [reports, setReports] = useState<Report[] | null>(null)
  const [cats, setCats] = useState<Category[]>([])
  const [newName, setNewName] = useState('')
  const [error, setError] = useState('')
  const [password, setPassword] = useState('')
  const [unlocking, setUnlocking] = useState(false)
  const load = async () => {
    try {
      setReports(await listReports())
      setCats(await listCategories(true))
    } catch (e) {
      setError((e as Error).message)
      setReports([])
    }
  }
  useEffect(() => { if (modUnlocked) void load() }, [modUnlocked])
  if (!profile?.is_moderator) return <Navigate to="/buddy" replace />
  if (!modUnlocked) {
    const unlock = async (e: React.FormEvent) => {
      e.preventDefault()
      setError('')
      setUnlocking(true)
      try {
        if (await unlockModeration(password)) await refreshModeration()
        else setError('Incorrect admin password.')
      } catch (err) {
        setError((err as Error).message)
      } finally {
        setUnlocking(false)
        setPassword('')
      }
    }
    return (
      <Card className="mx-auto max-w-md">
        <CardHeader><CardTitle className="text-lg">Unlock moderation</CardTitle></CardHeader>
        <CardContent>
          <form className="space-y-3" onSubmit={unlock}>
            <p className="text-sm text-muted-foreground">Enter the admin password to manage reports, categories and removals. Access lasts 8 hours on this account.</p>
            {error && <Notice kind="error">{error}</Notice>}
            <Input type="password" autoComplete="off" aria-label="Admin password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Admin password" />
            <Button type="submit" disabled={!password || unlocking}>{unlocking ? 'Checking…' : 'Unlock'}</Button>
          </form>
        </CardContent>
      </Card>
    )
  }
  const act = async (fn: () => Promise<void>) => {
    setError('')
    try { await fn(); await load(); reload() } catch (e) { setError((e as Error).message) }
  }
  const slugify = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">Moderation</h1>
        <Button size="sm" variant="outline" onClick={() => act(async () => { await lockModeration(); await refreshModeration() })}>Lock</Button>
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      <Card>
        <CardHeader><CardTitle className="text-base">Open reports</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {reports === null ? <Spinner /> : reports.length === 0 ? <EmptyState title="No open reports" /> : reports.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
              <div>
                <p>{r.reason}</p>
                {r.comment && <p className="mt-1 whitespace-pre-line rounded bg-slate-50 px-2 py-1 text-xs text-slate-700">Reported comment: “{r.comment.content}”</p>}
                <p className="text-xs text-muted-foreground">
                  {r.post_id ? 'Post' : r.comment ? 'Comment' : 'Comment (deleted)'} · {formatDate(r.created_at)}
                  {(r.post_id ?? r.comment?.post_id) && <> · <Link className="text-primary underline" to={`/buddy/posts/${r.post_id ?? r.comment?.post_id}`}>open post</Link></>}
                </p>
              </div>
              <div className="flex gap-1">
                <Button size="sm" variant="outline" onClick={() => act(() => setReportStatus(r.id, 'resolved'))}>Resolved</Button>
                <Button size="sm" variant="ghost" onClick={() => act(() => setReportStatus(r.id, 'dismissed'))}>Dismiss</Button>
              </div>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">Remove posts from the post page. Hide comments on the post page. Ban accounts under Members.</p>
        </CardContent>
      </Card>
      <MembersCard />
      <DataSyncCard />
      <Card>
        <CardHeader><CardTitle className="text-base">Research categories</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (newName.trim().length > 2) void act(async () => { await saveCategory({ name: newName.trim(), slug: slugify(newName) }); setNewName('') }) }}>
            <Input aria-label="New category name" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New category name" />
            <Button type="submit">Add</Button>
          </form>
          <ul className="divide-y text-sm">
            {cats.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 py-2">
                <span className={c.is_active ? '' : 'text-muted-foreground line-through'}>{c.name}</span>
                <span className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => {
                    const name = window.prompt('Rename category', c.name)
                    if (name && name.trim().length > 2) void act(() => saveCategory({ ...c, name: name.trim() }))
                  }}>Rename</Button>
                  <Button size="sm" variant="ghost" onClick={() => act(() => saveCategory({ ...c, is_active: !c.is_active }))}>{c.is_active ? 'Disable' : 'Enable'}</Button>
                  <Button size="sm" variant="ghost" className="text-red-700" onClick={() => { if (window.confirm(`Delete "${c.name}"? Posts keep the old tag.`)) void act(() => deleteCategory(c.id)) }}>Delete</Button>
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <AdminPasswordCard />
    </div>
  )
}
