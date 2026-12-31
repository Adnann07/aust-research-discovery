import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, Textarea } from '@/components/ui/textarea'
import { Notice, Spinner } from '@/components/buddy/common'
import { useBuddyAuth } from '@/hooks/useBuddyAuth'
import { useBuddyCategories } from '@/pages/buddy/BuddyLayout'
import { createPost, getPost, updatePost, type PostInput } from '@/lib/buddy'
import { BUDDY_DEPARTMENTS, RESEARCH_STAGES, SUPERVISOR_STATUSES, splitList } from '@/lib/buddyConfig'

const EMPTY = {
  title: '', description: '', investigation: '', partner_requirements: '', categories: [] as string[], keywords: '', methodology: '',
  required_skills: '', preferred_department: '', collaborators_needed: '', research_stage: '', supervisor_status: '', duration: '', notes: '',
}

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
        setForm({
          title: p.title, description: p.description, investigation: p.investigation, partner_requirements: p.partner_requirements,
          categories: p.categories, keywords: p.keywords.join(', '), methodology: p.methodology ?? '', required_skills: p.required_skills.join(', '),
          preferred_department: p.preferred_department ?? '', collaborators_needed: p.collaborators_needed ? String(p.collaborators_needed) : '',
          research_stage: p.research_stage ?? '', supervisor_status: p.supervisor_status ?? '', duration: p.duration ?? '', notes: p.notes ?? '',
        })
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [id, session?.user.id])

  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const errs: Record<string, string> = {}
    if (form.title.trim().length < 8) errs.title = 'Title must be at least 8 characters.'
    if (!form.categories.length) errs.categories = 'Choose at least one category.'
    if (form.categories.length > 5) errs.categories = 'Choose at most 5 categories.'
    if (form.description.trim().length < 30) errs.description = 'Describe the idea in at least 30 characters.'
    if (form.investigation.trim().length < 10) errs.investigation = 'Explain what you want to investigate (at least 10 characters).'
    if (form.partner_requirements.trim().length < 10) errs.partner_requirements = 'Describe the partner you are looking for (at least 10 characters).'
    const n = form.collaborators_needed ? Number(form.collaborators_needed) : null
    if (n !== null && (!Number.isInteger(n) || n < 1 || n > 20)) errs.collaborators_needed = 'Enter a number from 1 to 20.'
    setErrors(errs)
    if (Object.keys(errs).length) return
    const input: PostInput = {
      title: form.title.trim(), description: form.description.trim(), investigation: form.investigation.trim(),
      partner_requirements: form.partner_requirements.trim(), categories: form.categories, keywords: splitList(form.keywords),
      methodology: form.methodology.trim() || null, required_skills: splitList(form.required_skills),
      preferred_department: form.preferred_department || null, collaborators_needed: n, research_stage: form.research_stage || null,
      supervisor_status: form.supervisor_status || null, duration: form.duration.trim() || null, notes: form.notes.trim() || null,
    }
    setBusy(true)
    setError('')
    try {
      if (id) {
        await updatePost(id, input)
        navigate(`/buddy/posts/${id}`, { state: { flash: 'Post updated.' } })
      } else {
        const newId = await createPost(input)
        navigate(`/buddy/posts/${newId}`, { state: { flash: 'Your research idea is published.' } })
      }
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  if (loading) return <Spinner />
  return (
    <Card className="mx-auto max-w-3xl">
      <CardHeader><CardTitle>{id ? 'Edit research post' : 'Post a research idea'}</CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <F id="p-title" label="Research title *" error={errors.title}><Input id="p-title" value={form.title} onChange={set('title')} maxLength={200} /></F>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Research categories * <span className="font-normal text-muted-foreground">(up to 5)</span></legend>
            <div className="grid gap-1 rounded-md border p-3 sm:grid-cols-2">
              {[...categories, ...form.categories.filter((s) => !categories.some((c) => c.slug === s)).map((s) => ({ slug: s, name: `${s} (retired)` }))].map((c) => (
                <label key={c.slug} className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={form.categories.includes(c.slug)}
                    onChange={(e) => setForm((f) => ({ ...f, categories: e.target.checked ? [...f.categories, c.slug] : f.categories.filter((x) => x !== c.slug) }))}
                  />
                  {c.name}
                </label>
              ))}
            </div>
            {errors.categories && <p className="text-xs text-red-700" role="alert">{errors.categories}</p>}
          </fieldset>
          <F id="p-desc" label="Research description *" error={errors.description}><Textarea id="p-desc" rows={5} value={form.description} onChange={set('description')} maxLength={5000} /></F>
          <F id="p-inv" label="What do you want to investigate? *" error={errors.investigation}><Textarea id="p-inv" value={form.investigation} onChange={set('investigation')} maxLength={3000} /></F>
          <F id="p-partner" label="What kind of research partner are you looking for? *" error={errors.partner_requirements}><Textarea id="p-partner" value={form.partner_requirements} onChange={set('partner_requirements')} maxLength={2000} /></F>
          <div className="grid gap-4 sm:grid-cols-2">
            <F id="p-kw" label="Keywords" hint="Comma separated"><Input id="p-kw" value={form.keywords} onChange={set('keywords')} placeholder="e.g. Bangla NLP, sentiment analysis" /></F>
            <F id="p-skills" label="Required technical skills" hint="Comma separated"><Input id="p-skills" value={form.required_skills} onChange={set('required_skills')} placeholder="e.g. Python, PyTorch" /></F>
            <F id="p-stage" label="Current research stage">
              <Select id="p-stage" value={form.research_stage} onChange={set('research_stage')}>
                <option value="">Not specified</option>
                {Object.entries(RESEARCH_STAGES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            </F>
            <F id="p-dept" label="Preferred partner department">
              <Select id="p-dept" value={form.preferred_department} onChange={set('preferred_department')}>
                <option value="">Any department</option>
                {BUDDY_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
              </Select>
            </F>
            <F id="p-n" label="Collaborators needed" error={errors.collaborators_needed}><Input id="p-n" type="number" min={1} max={20} value={form.collaborators_needed} onChange={set('collaborators_needed')} /></F>
            <F id="p-sup" label="Supervisor">
              <Select id="p-sup" value={form.supervisor_status} onChange={set('supervisor_status')}>
                <option value="">Not specified</option>
                {Object.entries(SUPERVISOR_STATUSES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            </F>
            <F id="p-dur" label="Expected duration"><Input id="p-dur" value={form.duration} onChange={set('duration')} placeholder="e.g. 6 months" maxLength={80} /></F>
          </div>
          <F id="p-meth" label="Preferred methodology"><Textarea id="p-meth" value={form.methodology} onChange={set('methodology')} maxLength={2000} /></F>
          <F id="p-notes" label="Additional notes"><Textarea id="p-notes" value={form.notes} onChange={set('notes')} maxLength={2000} /></F>
          <p className="text-xs text-muted-foreground">Do not include phone numbers, emails or other contact details. Collaborators talk in the public comments on your post.</p>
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
