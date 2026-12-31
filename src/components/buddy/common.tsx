import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AlertCircle, CheckCircle2, Loader2, MessageSquare, Users } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { COLLAB_STATUSES, RESEARCH_STAGES } from '@/lib/buddyConfig'
import type { Category, ResearchPost } from '@/lib/buddy'
import { formatDate } from '@/lib/utils'

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground" role="status">
      <Loader2 className="h-4 w-4 animate-spin" /> {label}
    </div>
  )
}

export function Notice({ kind, children }: { kind: 'error' | 'success' | 'info'; children: ReactNode }) {
  const styles = {
    error: 'border-red-200 bg-red-50 text-red-800',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    info: 'border-blue-200 bg-blue-50 text-blue-800',
  }[kind]
  const Icon = kind === 'success' ? CheckCircle2 : AlertCircle
  return (
    <div className={`flex items-start gap-2 rounded-md border px-3 py-2 text-sm ${styles}`} role={kind === 'error' ? 'alert' : 'status'}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div>{children}</div>
    </div>
  )
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed bg-white px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-2 text-sm text-muted-foreground">{children}</div>}
    </div>
  )
}

export function StatusBadge({ status }: { status: ResearchPost['collaboration_status'] }) {
  const variant = ({ looking: 'success', ongoing: 'accent', found: 'purple', closed: 'secondary' } as const)[status]
  return <Badge variant={variant}>{COLLAB_STATUSES[status]}</Badge>
}

export function categoryName(cats: Category[], slug: string) {
  return cats.find((c) => c.slug === slug)?.name ?? slug
}

export function PostCard({ post, categories, actions }: { post: ResearchPost; categories: Category[]; actions?: ReactNode }) {
  return (
    <Card className="transition-colors hover:border-primary/40">
      <CardContent className="space-y-3 p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <Link to={`/buddy/posts/${post.id}`} className="text-base font-semibold leading-snug text-slate-900 hover:text-primary hover:underline">
            {post.title}
          </Link>
          <StatusBadge status={post.collaboration_status} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {post.categories.map((c) => (
            <Badge key={c} variant="accent">{categoryName(categories, c)}</Badge>
          ))}
          {post.research_stage && <Badge variant="outline">{RESEARCH_STAGES[post.research_stage]}</Badge>}
          {post.is_removed && <Badge variant="warning">Removed by moderator</Badge>}
        </div>
        <p className="line-clamp-3 whitespace-pre-line text-sm text-slate-700">{post.description}</p>
        {post.keywords.length > 0 && (
          <div className="flex flex-wrap gap-1 text-xs text-muted-foreground">
            {post.keywords.map((k) => (
              <span key={k} className="rounded bg-slate-100 px-1.5 py-0.5">#{k}</span>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs text-muted-foreground">
          <span>
            <span className="font-medium text-slate-700">{post.author?.full_name ?? 'Student'}</span>
            {post.author?.department && ` · ${post.author.department}`}
            {post.author?.academic_level && ` · ${post.author.academic_level}`}
            {` · ${formatDate(post.created_at)}`}
          </span>
          <span className="flex items-center gap-3">
            <span className="flex items-center gap-1" title="Comments"><MessageSquare className="h-3.5 w-3.5" /> {post.comment_count}</span>
            <span className="flex items-center gap-1" title="Students interested"><Users className="h-3.5 w-3.5" /> {post.interest_count}</span>
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline"><Link to={`/buddy/posts/${post.id}`}>View details</Link></Button>
          {actions}
        </div>
      </CardContent>
    </Card>
  )
}

export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel = 'Confirm', destructive, onConfirm }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: string
  description: string
  confirmLabel?: string
  destructive?: boolean
  onConfirm: () => Promise<void> | void
}) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          <Button
            variant={destructive ? 'destructive' : 'default'}
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await onConfirm()
                onOpenChange(false)
              } finally {
                setBusy(false)
              }
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function ReportDialog({ open, onOpenChange, what, onSubmit }: { open: boolean; onOpenChange: (o: boolean) => void; what: string; onSubmit: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); setError('') }}>
      <DialogContent>
        <DialogTitle>Report {what}</DialogTitle>
        <DialogDescription>Moderators will review it. Reports are not shown to other students.</DialogDescription>
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault()
            if (reason.trim().length < 5) return setError('Please describe the problem (at least 5 characters).')
            setBusy(true)
            try {
              await onSubmit(reason)
              setReason('')
              onOpenChange(false)
            } catch (err) {
              setError((err as Error).message)
            } finally {
              setBusy(false)
            }
          }}
        >
          <Label htmlFor="report-reason">Reason</Label>
          <Textarea id="report-reason" value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} placeholder="Spam, harassment, off-topic, personal information…" />
          {error && <Notice kind="error">{error}</Notice>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy}>Submit report</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
