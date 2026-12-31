import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Notice, Spinner } from '@/components/buddy/common'
import { useBuddyAuth } from '@/hooks/useBuddyAuth'
import { useBuddyCategories } from '@/pages/buddy/BuddyLayout'
import { createPost, getPost, updatePost, type PostInput } from '@/lib/buddy'
import { splitList } from '@/lib/buddyConfig'
import { cn } from '@/lib/utils'

const EMPTY = { title: '', description: '', categories: [] as string[], keywords: '' }

export function BuddyPostFormPage() {
  const { id } = useParams()
  const { session } = useBuddyAuth()
  const { categories } = useBuddyCategories()
  const navigate = useNavigate()
  const [form, setForm] = useState(EMPTY)
  const [loading, setLoading] = useState(Boolean(id))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!id) return
    getPost(id)
      .then((p) => {
        if (!p || p.author_id !== session?.user.id) return setError('You can only edit your own posts.')
        setForm({ title: p.title, description: p.description, categories: p.categories, keywords: [...p.keywords, ...p.required_skills].join(', ') })
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [id, session?.user.id])

  const set = (k: 'title' | 'description' | 'keywords') => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const toggle = (slug: string) =>
    setForm((f) => ({ ...f, categories: f.categories.includes(slug) ? f.categories.filter((x) => x !== slug) : [...f.categories, slug] }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const errs: Record<string, string> = {}
    if (form.title.trim().length < 5) errs.title = 'Give your post a short title (at least 5 characters).'
    if (form.description.trim().length < 20) errs.description = 'Describe what you are looking for (at least 20 characters).'
    if (form.categories.length > 5) errs.categories = 'Choose at most 5 topics.'
    setErrors(errs)
    if (Object.keys(errs).length) return
    const tags = splitList(form.keywords, 30)
    const input: PostInput = {
      title: form.title.trim(),
      description: form.description.trim(),
      categories: form.categories,
      keywords: tags.slice(0, 15),
      required_skills: tags.slice(15),
    }
    setBusy(true)
    setError('')
    try {
      if (id) {
        await updatePost(id, input)
        navigate(`/buddy/posts/${id}`, { state: { flash: 'Post updated.' } })
      } else {
        const newId = await createPost(input)
        navigate(`/buddy/posts/${newId}`, { state: { flash: 'Your post is published.' } })
      }
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  if (loading) return <Spinner />
  const options = [...categories, ...form.categories.filter((s) => !categories.some((c) => c.slug === s)).map((s) => ({ slug: s, name: `${s} (retired)` }))]
  return (
    <Card className="mx-auto max-w-2xl">
      <CardHeader><CardTitle>{id ? 'Edit your post' : 'Post a research idea'}</CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <F id="p-title" label="Title" error={errors.title}>
            <Input id="p-title" value={form.title} onChange={set('title')} maxLength={200} placeholder="e.g. Looking for a partner on Bangla fake-news detection" />
          </F>
          <F id="p-desc" label="What are you looking for?" error={errors.description} hint="Your idea, what you want to explore, and the kind of partner or skills you need. Write it in your own words.">
            <Textarea id="p-desc" rows={7} value={form.description} onChange={set('description')} maxLength={5000} />
          </F>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Topics <span className="font-normal text-muted-foreground">(optional, up to 5)</span></legend>
            <div className="flex flex-wrap gap-1.5">
              {options.map((c) => {
                const on = form.categories.includes(c.slug)
                return (
                  <button
                    key={c.slug}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(c.slug)}
                    className={cn('rounded-full border px-3 py-1 text-xs', on ? 'border-primary bg-primary text-primary-foreground' : 'bg-white text-slate-700 hover:border-primary/50')}
                  >
                    {c.name}
                  </button>
                )
              })}
            </div>
            {errors.categories && <p className="text-xs text-red-700" role="alert">{errors.categories}</p>}
          </fieldset>
          <F id="p-kw" label="Keywords or skills (optional)" hint="Comma separated, e.g. Python, NLP, survey design">
            <Input id="p-kw" value={form.keywords} onChange={set('keywords')} />
          </F>
          <p className="text-xs text-muted-foreground">Don't include phone numbers, emails or other contact details. Collaborators reply in the public comments.</p>
          {error && <Notice kind="error">{error}</Notice>}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>{busy ? 'Saving…' : id ? 'Save changes' : 'Publish'}</Button>
            <Button type="button" variant="outline" onClick={() => navigate(-1)}>Cancel</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

function F({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p className="text-xs text-red-700" role="alert">{error}</p>}
    </div>
  )
}
