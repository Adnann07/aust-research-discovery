import { useEffect, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, Textarea } from '@/components/ui/textarea'
import { Notice } from '@/components/buddy/common'
import { ChangePasswordCard } from '@/components/buddy/ChangePasswordCard'
import { useBuddyAuth } from '@/hooks/useBuddyAuth'
import { getMyPrivate, updateProfile } from '@/lib/buddy'
import { BUDDY_DEPARTMENTS, splitList } from '@/lib/buddyConfig'

export function BuddyProfilePage() {
  const { profile, refreshProfile } = useBuddyAuth()
  const [priv, setPriv] = useState<{ student_id: string; institutional_email: string } | null>(null)
  const [form, setForm] = useState({
    full_name: profile?.full_name ?? '', department: profile?.department ?? '', academic_level: profile?.academic_level ?? '',
    research_interests: profile?.research_interests.join(', ') ?? '', technical_skills: profile?.technical_skills.join(', ') ?? '',
    topics_to_explore: profile?.topics_to_explore.join(', ') ?? '', research_experience: profile?.research_experience ?? '', bio: profile?.bio ?? '',
  })
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { getMyPrivate().then(setPriv).catch(() => setPriv(null)) }, [])
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!profile) return
    if (form.full_name.trim().length < 2) return setMsg({ kind: 'error', text: 'Enter your full name.' })
    setBusy(true)
    setMsg(null)
    try {
      await updateProfile(profile.id, {
        full_name: form.full_name.trim(), department: form.department, academic_level: form.academic_level.trim() || null,
        research_interests: splitList(form.research_interests, 20), technical_skills: splitList(form.technical_skills, 20),
        topics_to_explore: splitList(form.topics_to_explore, 20), research_experience: form.research_experience.trim() || null, bio: form.bio.trim() || null,
      })
      await refreshProfile()
      setMsg({ kind: 'success', text: 'Profile saved.' })
    } catch (err) {
      setMsg({ kind: 'error', text: (err as Error).message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
    <Card>
      <CardHeader>
        <CardTitle>My research profile</CardTitle>
        <CardDescription>Your name, department, level, research interests and skills are shown publicly on posts you publish, comment on or express interest in.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4">
          {priv && (
            <div className="rounded-md border bg-slate-50 p-3 text-xs text-muted-foreground">
              Private, visible only to you: student ID <strong>{priv.student_id}</strong> · {priv.institutional_email}. These cannot be changed here.
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Row id="pf-name" label="Full name"><Input id="pf-name" value={form.full_name} onChange={set('full_name')} maxLength={120} /></Row>
            <Row id="pf-dept" label="Department">
              <Select id="pf-dept" value={form.department} onChange={set('department')}>
                {!BUDDY_DEPARTMENTS.includes(form.department) && <option value={form.department}>{form.department}</option>}
                {BUDDY_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
              </Select>
            </Row>
            <Row id="pf-level" label="Academic year / level"><Input id="pf-level" value={form.academic_level} onChange={set('academic_level')} maxLength={60} /></Row>
          </div>
          <Row id="pf-int" label="Research interests" hint="Comma separated"><Input id="pf-int" value={form.research_interests} onChange={set('research_interests')} /></Row>
          <Row id="pf-skills" label="Technical skills" hint="Comma separated"><Input id="pf-skills" value={form.technical_skills} onChange={set('technical_skills')} /></Row>
          <Row id="pf-topics" label="Research topics I want to explore" hint="Comma separated"><Input id="pf-topics" value={form.topics_to_explore} onChange={set('topics_to_explore')} /></Row>
          <Row id="pf-exp" label="Research experience (optional)"><Textarea id="pf-exp" value={form.research_experience} onChange={set('research_experience')} maxLength={1500} /></Row>
          <Row id="pf-bio" label="Short bio (optional)"><Textarea id="pf-bio" value={form.bio} onChange={set('bio')} maxLength={1500} /></Row>
          {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
          <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</Button>
        </form>
      </CardContent>
    </Card>
    <ChangePasswordCard />
    </div>
  )
}

function Row({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}
