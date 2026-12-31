import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Card, CardContent } from '@/components/ui/card'
import { Notice, Spinner } from '@/components/buddy/common'
import { useBuddyCategories } from '@/pages/buddy/BuddyLayout'
import { categoryCounts } from '@/lib/buddy'

export function BuddyTopicsPage() {
  const { categories } = useBuddyCategories()
  const [counts, setCounts] = useState<Record<string, number> | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    categoryCounts().then(setCounts).catch((e) => { setError(e.message); setCounts({}) })
  }, [])
  if (counts === null || !categories.length) return <Spinner />
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">Explore research topics</h1>
        <p className="text-sm text-muted-foreground">Open collaboration posts in each category. Choose one to see its posts.</p>
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {categories.map((c) => (
          <Link key={c.slug} to={`/buddy?cat=${encodeURIComponent(c.slug)}`}>
            <Card className="h-full transition-colors hover:border-primary/50">
              <CardContent className="flex items-center justify-between gap-3 p-4">
                <span className="font-medium">{c.name}</span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-muted-foreground" title="Open posts">{counts[c.slug] ?? 0}</span>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  )
}
