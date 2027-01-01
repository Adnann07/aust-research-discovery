import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Flag, Pencil, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Select, Textarea } from '@/components/ui/textarea'
import { ConfirmDialog, EmptyState, Notice, ReportDialog, Spinner, StatusBadge, categoryName } from '@/components/buddy/common'
import { useBuddyAuth } from '@/hooks/useBuddyAuth'
import { useBuddyCategories } from '@/pages/buddy/BuddyLayout'
import {
  addComment, addInterest, addInterestReply, deleteComment, deleteInterestReply, deletePost, editComment, getPost, hasInterest,
  interestedStudents, listComments, listInterestReplies, moderatePost, reportContent, setCommentHidden, updatePost, withdrawInterest,
  type Interest, type InterestReply, type ResearchComment, type ResearchPost,
} from '@/lib/buddy'
import { COLLAB_STATUSES, RESEARCH_STAGES, SUPERVISOR_STATUSES } from '@/lib/buddyConfig'
import { formatDate } from '@/lib/utils'

export function BuddyPostPage() {
  const { id = '' } = useParams()
  const { session, profile, modUnlocked, verified } = useBuddyAuth()
  const uid = session?.user.id ?? ''
  const { categories } = useBuddyCategories()
  const location = useLocation()
  const navigate = useNavigate()
  const [post, setPost] = useState<ResearchPost | null | undefined>(undefined)
  const [interested, setInterested] = useState(false)
  const [interests, setInterests] = useState<Interest[]>([])
  const [replies, setReplies] = useState<InterestReply[]>([])
  const [comments, setComments] = useState<ResearchComment[]>([])
  const [flash, setFlash] = useState((location.state as { flash?: string } | null)?.flash ?? '')
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [reportPost, setReportPost] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const isAuthor = post?.author_id === uid
  const isMod = Boolean(profile?.is_moderator) && modUnlocked

  const reload = useCallback(async () => {
    try {
      const p = await getPost(id)
      setPost(p)
      if (!p) return
      const [c, mine, ints] = await Promise.all([listComments(id), uid ? hasInterest(id, uid) : Promise.resolve(false), interestedStudents(id)])
      setComments(c)
      setInterested(mine)
      setInterests(ints)
      setReplies(await listInterestReplies(ints.map((i) => i.id)).catch(() => []))
    } catch (e) {
      setError((e as Error).message)
      setPost((p) => p ?? null)
    }
  }, [id, uid])
  useEffect(() => { void reload() }, [reload])

  const run = async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      if (ok) setFlash(ok)
      await reload()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (post === undefined) return <Spinner />
  if (post === null) return <EmptyState title="Post not found">It may have been deleted or removed. <Link className="text-primary underline" to="/buddy">Back to the feed</Link></EmptyState>

  const closed = post.collaboration_status === 'closed' || post.is_removed
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Button variant="ghost" size="sm" onClick={() => navigate(-1)}><ArrowLeft /> Back</Button>
      {flash && <Notice kind="success">{flash}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      {post.is_removed && <Notice kind="error">A moderator removed this post. Only you and moderators can see it.</Notice>}

      <Card>
        <CardHeader className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <CardTitle className="text-2xl leading-tight">{post.title}</CardTitle>
            <StatusBadge status={post.collaboration_status} />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {post.categories.map((c) => <Badge key={c} variant="accent">{categoryName(categories, c)}</Badge>)}
          </div>
          <p className="text-sm text-muted-foreground">
            Posted by <span className="font-medium text-slate-800">{post.author?.full_name}</span>
            {post.author?.department && ` · ${post.author.department}`}
            {post.author?.academic_level && ` · ${post.author.academic_level}`} · {formatDate(post.created_at)}
          </p>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <p className="whitespace-pre-line text-slate-700">{post.description}</p>
          {post.investigation && <Section title="What I want to investigate" text={post.investigation} />}
          {post.partner_requirements && <Section title="Research partner wanted" text={post.partner_requirements} />}
          {post.methodology && <Section title="Preferred methodology" text={post.methodology} />}
          <dl className="grid gap-3 sm:grid-cols-2">
            {post.research_stage && <Meta k="Research stage" v={RESEARCH_STAGES[post.research_stage]} />}
            {post.preferred_department && <Meta k="Preferred department" v={post.preferred_department} />}
            {post.collaborators_needed && <Meta k="Collaborators needed" v={String(post.collaborators_needed)} />}
            {post.supervisor_status && <Meta k="Supervisor" v={SUPERVISOR_STATUSES[post.supervisor_status]} />}
            {post.duration && <Meta k="Expected duration" v={post.duration} />}
            {post.keywords.length + post.required_skills.length > 0 && <Meta k="Keywords and skills" v={[...post.keywords, ...post.required_skills].join(', ')} />}
          </dl>
          {post.notes && <Section title="Additional notes" text={post.notes} />}

          <div className="flex flex-wrap items-center gap-2 border-t pt-4">
            {!verified ? (
              <Button asChild size="sm"><Link to="/buddy/auth" state={{ from: location.pathname }}>Sign in to express interest or comment</Link></Button>
            ) : isAuthor ? (
              <>
                <Button asChild size="sm" variant="outline"><Link to={`/buddy/posts/${post.id}/edit`}><Pencil /> Edit</Link></Button>
                <Label htmlFor="status" className="sr-only">Collaboration status</Label>
                <Select
                  id="status"
                  className="h-8 w-auto text-xs"
                  value={post.collaboration_status}
                  disabled={busy}
                  onChange={(e) => run(() => updatePost(post.id, { collaboration_status: e.target.value as ResearchPost['collaboration_status'] }), 'Status updated.')}
                >
                  {Object.entries(COLLAB_STATUSES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </Select>
                <Button size="sm" variant="outline" className="text-red-700" onClick={() => setConfirmDelete(true)}><Trash2 /> Delete</Button>
              </>
            ) : interested ? (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => withdrawInterest(post.id, uid), 'Interest withdrawn.')}>Withdraw interest</Button>
            ) : (
              <div className="flex w-full flex-wrap items-end gap-2">
                <div className="min-w-[220px] flex-1 space-y-1">
                  <Label htmlFor="interest-note" className="text-xs">Optional note for the author (skills or interests you bring)</Label>
                  <Textarea id="interest-note" className="min-h-[44px]" rows={1} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} disabled={closed} />
                </div>
                <Button size="sm" disabled={busy || closed} onClick={() => run(async () => { await addInterest(post.id, note); setNote('') }, 'Interest recorded. It is listed publicly on this post.')}>
                  Express interest
                </Button>
              </div>
            )}
            <span className="ml-auto text-xs text-muted-foreground">{post.interest_count} interested · {post.comment_count} comments</span>
            {verified && !isAuthor && <Button size="sm" variant="ghost" onClick={() => setReportPost(true)}><Flag /> Report</Button>}
            {isMod && (
              <Button size="sm" variant="ghost" className="text-red-700" disabled={busy} onClick={() => run(() => moderatePost(post.id, !post.is_removed), post.is_removed ? 'Post restored.' : 'Post removed.')}>
                {post.is_removed ? 'Restore post' : 'Remove (moderator)'}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <InterestedStudents
        interests={interests}
        replies={replies}
        uid={verified ? uid : ''}
        postAuthor={post.author_id}
        closed={closed}
        onChange={reload}
      />

      <Comments post={post} comments={comments} uid={verified ? uid : ''} canModerate={isAuthor || isMod} closed={closed} onChange={reload} />

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this post?"
        description="The post, its comments and interest records will be permanently deleted."
        confirmLabel="Delete post"
        destructive
        onConfirm={async () => {
          try {
            await deletePost(post.id)
            navigate('/buddy/mine', { state: { flash: 'Post deleted.' } })
          } catch (e) {
            setError((e as Error).message)
          }
        }}
      />
      <ReportDialog open={reportPost} onOpenChange={setReportPost} what="post" onSubmit={async (r) => { await reportContent({ postId: post.id }, r); setFlash('Report sent to moderators.') }} />
    </div>
  )
}

function InterestedStudents({ interests, replies, uid, postAuthor, closed, onChange }: {
  interests: Interest[]; replies: InterestReply[]; uid: string; postAuthor: string; closed: boolean; onChange: () => Promise<void>
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Interested students ({interests.length})</CardTitle>
        <p className="text-xs text-muted-foreground">Public. The post author and each interested student can reply in that student’s thread.</p>
      </CardHeader>
      <CardContent>
        {interests.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nobody has expressed interest yet.</p>
        ) : (
          <ul className="divide-y">
            {interests.map((i) => (
              <InterestThread
                key={i.id}
                interest={i}
                replies={replies.filter((r) => r.interest_id === i.id)}
                uid={uid}
                postAuthor={postAuthor}
                canReply={Boolean(uid) && !closed && (uid === postAuthor || uid === i.student_id)}
                onChange={onChange}
              />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function InterestThread({ interest: i, replies, uid, postAuthor, canReply, onChange }: {
  interest: Interest; replies: InterestReply[]; uid: string; postAuthor: string; canReply: boolean; onChange: () => Promise<void>
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const act = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      await onChange()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="py-3 text-sm">
      <p className="font-medium">{i.student?.full_name ?? 'Student'} <span className="font-normal text-muted-foreground">· {i.student?.department}{i.student?.academic_level && ` · ${i.student.academic_level}`} · {formatDate(i.created_at)}</span></p>
      {i.note && <p className="mt-1 whitespace-pre-line text-slate-700">“{i.note}”</p>}
      {(i.student?.research_interests?.length || i.student?.technical_skills?.length) ? (
        <p className="mt-1 text-xs text-muted-foreground">
          {i.student?.research_interests?.length ? `Interests: ${i.student.research_interests.join(', ')}. ` : ''}
          {i.student?.technical_skills?.length ? `Skills: ${i.student.technical_skills.join(', ')}.` : ''}
        </p>
      ) : null}
      {replies.length > 0 && (
        <div className="ml-6 mt-2 space-y-2 border-l-2 pl-4">
          {replies.map((r) => (
            <div key={r.id} className="rounded-md border bg-white p-3">
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-slate-800">{r.author?.full_name ?? 'Student'}</span>
                {r.author_id === postAuthor && <Badge variant="secondary" className="ml-1 px-1.5 py-0 text-[10px]">Author</Badge>}
                {' '}· {formatDate(r.created_at)}
              </p>
              <p className="mt-1 whitespace-pre-line text-sm text-slate-800">{r.content}</p>
              {r.author_id === uid && (
                <Button size="sm" variant="ghost" className="mt-1 h-7 px-2 text-xs text-red-700" disabled={busy} onClick={() => act(() => deleteInterestReply(r.id))}>Delete</Button>
              )}
            </div>
          ))}
        </div>
      )}
      {canReply && (
        <form
          className="ml-6 mt-2 space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (text.trim()) void act(async () => { await addInterestReply(i.id, text); setText('') })
          }}
        >
          <Label htmlFor={`ireply-${i.id}`} className="sr-only">Reply to {i.student?.full_name}</Label>
          <Textarea id={`ireply-${i.id}`} className="min-h-[44px]" rows={1} value={text} onChange={(e) => setText(e.target.value)} maxLength={3000} placeholder="Write a public reply…" />
          <Button size="sm" type="submit" disabled={busy || !text.trim()}>{busy ? 'Replying…' : 'Reply'}</Button>
        </form>
      )}
      {error && <div className="mt-2"><Notice kind="error">{error}</Notice></div>}
    </li>
  )
}

function Section({ title, text }: { title: string; text: string }) {
  return (
    <section>
      <h3 className="mb-1 font-semibold text-slate-900">{title}</h3>
      <p className="whitespace-pre-line text-slate-700">{text}</p>
    </section>
  )
}

function Meta({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{k}</dt>
      <dd className="text-slate-800">{v}</dd>
    </div>
  )
}

function Comments({ post, comments, uid, canModerate, closed, onChange }: {
  post: ResearchPost; comments: ResearchComment[]; uid: string; canModerate: boolean; closed: boolean; onChange: () => Promise<void>
}) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // Replies whose parent is hidden from this viewer are shown at top level so they stay reachable.
  const roots = useMemo(() => {
    const ids = new Set(comments.map((c) => c.id))
    return comments.filter((c) => !c.parent_comment_id || !ids.has(c.parent_comment_id))
  }, [comments])
  const replies = (id: string) => comments.filter((c) => c.parent_comment_id === id)

  const submit = async (content: string, parent: string | null) => {
    if (!content.trim()) return false
    setBusy(true)
    setError('')
    try {
      await addComment(post.id, content, parent)
      await onChange()
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Public discussion</CardTitle>
        <p className="text-xs text-muted-foreground">Comments are public. Ask about the idea, methodology, data or skills. There is no private messaging.</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {roots.length === 0 && <p className="text-sm text-muted-foreground">No comments yet.</p>}
        {roots.map((c) => (
          <CommentItem key={c.id} c={c} uid={uid} postAuthor={post.author_id} canModerate={canModerate} closed={closed} onChange={onChange} onReply={c.parent_comment_id || !uid ? undefined : (t) => submit(t, c.id)}>
            {replies(c.id).map((r) => (
              <CommentItem key={r.id} c={r} uid={uid} postAuthor={post.author_id} canModerate={canModerate} closed onChange={onChange} />
            ))}
          </CommentItem>
        ))}
        {error && <Notice kind="error">{error}</Notice>}
        {!uid ? (
          <p className="text-sm text-muted-foreground"><Link className="text-primary underline" to="/buddy/auth" state={{ from: `/buddy/posts/${post.id}` }}>Sign in</Link> with your AUST Google account to join the discussion.</p>
        ) : closed ? (
          <p className="text-sm text-muted-foreground">This post is closed, so new comments are disabled.</p>
        ) : (
          <form
            className="space-y-2"
            onSubmit={async (e) => {
              e.preventDefault()
              if (await submit(text, null)) setText('')
            }}
          >
            <Label htmlFor="new-comment">Add a comment</Label>
            <Textarea id="new-comment" value={text} onChange={(e) => setText(e.target.value)} maxLength={3000} placeholder="Ask a question or offer to help…" />
            <Button type="submit" size="sm" disabled={busy || !text.trim()}>{busy ? 'Posting…' : 'Post comment'}</Button>
          </form>
        )}
      </CardContent>
    </Card>
  )
}

function CommentItem({ c, uid, postAuthor, canModerate, closed, onChange, onReply, children }: {
  c: ResearchComment; uid: string; postAuthor: string; canModerate: boolean; closed: boolean
  onChange: () => Promise<void>; onReply?: (text: string) => Promise<boolean>; children?: React.ReactNode
}) {
  const [editing, setEditing] = useState(false)
  const [replying, setReplying] = useState(false)
  const [text, setText] = useState(c.content)
  const [reply, setReply] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [report, setReport] = useState(false)
  const [error, setError] = useState('')
  const mine = c.author_id === uid
  const act = async (fn: () => Promise<void>) => {
    setError('')
    try {
      await fn()
      await onChange()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className={c.parent_comment_id ? 'ml-6 border-l-2 pl-4' : ''}>
      <div className={`rounded-md border p-3 ${c.is_hidden ? 'bg-amber-50' : 'bg-white'}`}>
        <p className="text-xs text-muted-foreground">
          <span className="font-medium text-slate-800">{c.author?.full_name ?? 'Student'}</span>
          {c.author_id === postAuthor && <Badge variant="secondary" className="ml-1 px-1.5 py-0 text-[10px]">Author</Badge>}
          {c.author?.department && ` · ${c.author.department}`} · {formatDate(c.created_at)}
          {c.updated_at !== c.created_at && ' · edited'}
          {c.is_hidden && ' · hidden from other students'}
        </p>
        {editing ? (
          <form className="mt-2 space-y-2" onSubmit={async (e) => { e.preventDefault(); await act(() => editComment(c.id, text)); setEditing(false) }}>
            <Label htmlFor={`edit-${c.id}`} className="sr-only">Edit comment</Label>
            <Textarea id={`edit-${c.id}`} value={text} onChange={(e) => setText(e.target.value)} maxLength={3000} />
            <div className="flex gap-2"><Button size="sm" type="submit">Save</Button><Button size="sm" variant="ghost" type="button" onClick={() => setEditing(false)}>Cancel</Button></div>
          </form>
        ) : (
          <p className="mt-1 whitespace-pre-line text-sm text-slate-800">{c.content}</p>
        )}
        <div className="mt-2 flex flex-wrap gap-1 text-xs">
          {onReply && !closed && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setReplying((r) => !r)}>Reply</Button>}
          {mine && !editing && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setEditing(true)}>Edit</Button>}
          {mine && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-red-700" onClick={() => setConfirm(true)}>Delete</Button>}
          {canModerate && !mine && (
            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => act(() => setCommentHidden(c.id, !c.is_hidden))}>{c.is_hidden ? 'Unhide' : 'Hide'}</Button>
          )}
          {uid && !mine && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setReport(true)}>Report</Button>}
        </div>
        {error && <div className="mt-2"><Notice kind="error">{error}</Notice></div>}
      </div>
      {replying && onReply && (
        <form className="ml-6 mt-2 space-y-2" onSubmit={async (e) => { e.preventDefault(); if (await onReply(reply)) { setReply(''); setReplying(false) } }}>
          <Label htmlFor={`reply-${c.id}`} className="sr-only">Reply</Label>
          <Textarea id={`reply-${c.id}`} value={reply} onChange={(e) => setReply(e.target.value)} maxLength={3000} placeholder="Write a public reply…" />
          <Button size="sm" type="submit" disabled={!reply.trim()}>Reply</Button>
        </form>
      )}
      {children && <div className="mt-2 space-y-2">{children}</div>}
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="Delete comment?" description="This also deletes replies to it." confirmLabel="Delete" destructive onConfirm={() => act(() => deleteComment(c.id))} />
      <ReportDialog open={report} onOpenChange={setReport} what="comment" onSubmit={(r) => reportContent({ commentId: c.id }, r)} />
    </div>
  )
}
