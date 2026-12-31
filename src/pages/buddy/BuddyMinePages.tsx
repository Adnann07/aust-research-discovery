import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { PenSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState, Notice, PostCard, Spinner } from '@/components/buddy/common'
import { useBuddyAuth } from '@/hooks/useBuddyAuth'
import { useBuddyCategories } from '@/pages/buddy/BuddyLayout'
import { myInterestedPosts, myPosts, updatePost, withdrawInterest, type ResearchPost } from '@/lib/buddy'

export function BuddyMyPostsPage() {
  const { session } = useBuddyAuth()
  const { categories } = useBuddyCategories()
  const flash = (useLocation().state as { flash?: string } | null)?.flash
  const [posts, setPosts] = useState<ResearchPost[] | null>(null)
  const [error, setError] = useState('')
  const uid = session?.user.id ?? ''
  const load = () => myPosts(uid).then(setPosts).catch((e) => { setError(e.message); setPosts([]) })
  useEffect(() => { void load() }, [uid]) // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = async (p: ResearchPost) => {
    setError('')
    try {
      await updatePost(p.id, { collaboration_status: p.collaboration_status === 'closed' ? 'looking' : 'closed' })
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">My research posts</h1>
        <Button asChild><Link to="/buddy/new"><PenSquare /> Post a Research Idea</Link></Button>
      </div>
      {flash && <Notice kind="success">{flash}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      {posts === null ? <Spinner /> : posts.length === 0 ? (
        <EmptyState title="You have not posted any research ideas yet"><Link className="text-primary underline" to="/buddy/new">Post your first idea</Link></EmptyState>
      ) : posts.map((p) => (
        <PostCard key={p.id} post={p} categories={categories} actions={
          <>
            <Button asChild size="sm" variant="outline"><Link to={`/buddy/posts/${p.id}/edit`}>Edit</Link></Button>
            <Button size="sm" variant="outline" onClick={() => void toggle(p)}>{p.collaboration_status === 'closed' ? 'Reopen' : 'Close'}</Button>
          </>
        } />
      ))}
    </div>
  )
}

export function BuddyInterestsPage() {
  const { session } = useBuddyAuth()
  const { categories } = useBuddyCategories()
  const [posts, setPosts] = useState<ResearchPost[] | null>(null)
  const [unavailable, setUnavailable] = useState<string[]>([])
  const [error, setError] = useState('')
  const uid = session?.user.id ?? ''
  const load = () =>
    myInterestedPosts(uid)
      .then((r) => { setPosts(r.posts); setUnavailable(r.unavailable) })
      .catch((e) => { setError(e.message); setPosts([]) })
  const withdraw = async (id: string) => {
    try { await withdrawInterest(id, uid); await load() } catch (e) { setError((e as Error).message) }
  }
  useEffect(() => { void load() }, [uid]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Posts I am interested in</h1>
      {error && <Notice kind="error">{error}</Notice>}
      {unavailable.map((id) => (
        <div key={id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-white p-3 text-sm text-muted-foreground">
          A post you were interested in is no longer available.
          <Button size="sm" variant="ghost" onClick={() => void withdraw(id)}>Withdraw interest</Button>
        </div>
      ))}
      {posts === null ? <Spinner /> : posts.length === 0 && unavailable.length === 0 ? (
        <EmptyState title="You have not expressed interest in any posts yet"><Link className="text-primary underline" to="/buddy">Browse the research feed</Link></EmptyState>
      ) : posts.map((p) => (
        <PostCard key={p.id} post={p} categories={categories} actions={
          <Button size="sm" variant="ghost" onClick={() => void withdraw(p.id)}>Withdraw interest</Button>
        } />
      ))}
    </div>
  )
}
