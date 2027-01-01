import { useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select } from '@/components/ui/textarea'
import { Notice, Spinner } from '@/components/buddy/common'
import { useBuddyAuth } from '@/hooks/useBuddyAuth'
import { supabase } from '@/lib/supabase'
import { getProfile, unlockModeration } from '@/lib/buddy'
import { BUDDY_DEPARTMENTS, BUDDY_EMAIL_DOMAIN, normalizeBuddyStudentId, normalizeInstitutionalEmail } from '@/lib/buddyConfig'

const MIN_PASSWORD = 8

export function BuddyAuthPage() {
  const { configured, loading, session, verified, profile, signOut } = useBuddyAuth()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/buddy'
  const [tab, setTab] = useState('register')

  if (!configured) return <div className="container max-w-lg py-8"><Notice kind="error">Research Buddy is not configured on this deployment.</Notice></div>
  if (loading) return <Spinner />
  if (verified) return <Navigate to={from} replace />

  return (
    <div className="container max-w-lg space-y-4 py-8">
      <div className="text-center">
        <Users className="mx-auto h-10 w-10 text-primary" />
        <h1 className="mt-2 text-2xl font-bold">Research Buddy Network</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Register with your AUST email address to post ideas, comment and find research partners. All discussion happens in public comment threads.
        </p>
      </div>

      <Notice kind="info">
        This is an independent student project, not an official AUST login, and it is not affiliated with AUST. Your AUST email address is only
        used to check that you are a student. <strong>Create a new password for this site. Do not use your AUST email or portal password.</strong>
      </Notice>

      {session && !profile && (
        <Notice kind="error">
          No Research Buddy profile exists for this account. Register again with your student details, or contact the site administrators.{' '}
          <button className="underline" onClick={() => void signOut()}>Sign out</button>
        </Notice>
      )}
      {profile?.is_suspended && <Notice kind="error">This account has been suspended from Research Buddy by a moderator.</Notice>}

      <Card>
        <CardContent className="pt-6">
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="register">Register</TabsTrigger>
              <TabsTrigger value="signin">Sign in</TabsTrigger>
            </TabsList>
            <TabsContent value="register"><RegisterForm /></TabsContent>
            <TabsContent value="signin"><SignInForm /></TabsContent>
          </Tabs>
        </CardContent>
      </Card>
      <p className="text-center text-xs text-muted-foreground">
        Your student ID and email are never shown to other students.
      </p>
    </div>
  )
}

function authErrorMessage(err: { message?: string; status?: number } | null) {
  const msg = err?.message ?? 'Something went wrong. Please try again.'
  if (/rate limit|too many/i.test(msg)) return 'Too many attempts. Please wait a while and try again.'
  if (/invalid login credentials/i.test(msg)) return 'Wrong email or password.'
  if (/^user already registered$/i.test(msg)) return 'An account with this email already exists. Sign in instead.'
  return msg
}

function RegisterForm() {
  const [form, setForm] = useState({ fullName: '', studentId: '', email: '', department: '', level: '', password: '', confirm: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    const errs: Record<string, string> = {}
    const email = normalizeInstitutionalEmail(form.email)
    const sid = normalizeBuddyStudentId(form.studentId)
    if (form.fullName.trim().length < 2) errs.fullName = 'Enter your full name.'
    if (!sid) errs.studentId = 'Enter your AUST student ID (9 or 11 digits).'
    if (!email) errs.email = `Use your AUST email ending in @${BUDDY_EMAIL_DOMAIN}.`
    if (!form.department) errs.department = 'Choose your department.'
    if (form.password.length < MIN_PASSWORD) errs.password = `Use at least ${MIN_PASSWORD} characters.`
    else if (form.password !== form.confirm) errs.confirm = 'Passwords do not match.'
    setErrors(errs)
    setError('')
    if (Object.keys(errs).length || !supabase) return
    setBusy(true)
    const { data, error: err } = await supabase.auth.signUp({
      email: email!,
      password: form.password,
      options: { data: { full_name: form.fullName.trim(), student_id: sid, department: form.department, academic_level: form.level.trim() || null } },
    })
    setBusy(false)
    if (err) return setError(authErrorMessage(err))
    // Supabase returns a user with no identities instead of an error when the email is already registered.
    if (!data.session || !data.user?.identities?.length) setError('An account with this email already exists. Sign in instead.')
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-3" noValidate>
      <Field id="rb-name" label="Full name" error={errors.fullName}>
        <Input id="rb-name" autoComplete="name" value={form.fullName} onChange={set('fullName')} maxLength={120} />
      </Field>
      <Field id="rb-sid" label="AUST student ID" error={errors.studentId} hint="Kept private. One ID can be linked to only one account.">
        <Input id="rb-sid" inputMode="numeric" value={form.studentId} onChange={set('studentId')} placeholder="e.g. 200104123" maxLength={20} />
      </Field>
      <Field id="rb-email" label="AUST email address" error={errors.email} hint="We never ask for or access your AUST mailbox.">
        <Input id="rb-email" type="email" autoComplete="email" value={form.email} onChange={set('email')} placeholder={`name@${BUDDY_EMAIL_DOMAIN}`} />
      </Field>
      <Field id="rb-dept" label="Department" error={errors.department}>
        <Select id="rb-dept" value={form.department} onChange={set('department')}>
          <option value="">Select department…</option>
          {BUDDY_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
        </Select>
      </Field>
      <Field id="rb-level" label="Academic year / level (optional)">
        <Input id="rb-level" value={form.level} onChange={set('level')} placeholder="e.g. 3rd year, 2nd semester" maxLength={60} />
      </Field>
      <Field id="rb-pw" label="New password for this site" error={errors.password} hint={`At least ${MIN_PASSWORD} characters. Do not reuse your AUST email password.`}>
        <Input id="rb-pw" type="password" autoComplete="new-password" value={form.password} onChange={set('password')} />
      </Field>
      <Field id="rb-pw2" label="Confirm password" error={errors.confirm}>
        <Input id="rb-pw2" type="password" autoComplete="new-password" value={form.confirm} onChange={set('confirm')} />
      </Field>
      {error && <Notice kind="error">{error}</Notice>}
      <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</Button>
    </form>
  )
}

function SignInForm() {
  const { refreshModeration } = useBuddyAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    const norm = normalizeInstitutionalEmail(email)
    if (!norm) return setError(`Use your AUST email ending in @${BUDDY_EMAIL_DOMAIN}.`)
    if (!password) return setError('Enter your password.')
    if (!supabase) return
    setBusy(true)
    setError('')
    const { data, error: err } = await supabase.auth.signInWithPassword({ email: norm, password })
    if (!err && data.user) {
      // Moderators whose password matches the admin password enter moderation mode straight away.
      try {
        if ((await getProfile(data.user.id))?.is_moderator && (await unlockModeration(password))) await refreshModeration()
      } catch {
        /* moderation stays locked; it can still be unlocked on the Moderation page */
      }
    }
    setBusy(false)
    if (err) setError(authErrorMessage(err))
  }
  return (
    <form onSubmit={submit} className="mt-4 space-y-3" noValidate>
      <Field id="rb-signin-email" label="AUST email address">
        <Input id="rb-signin-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={`name@${BUDDY_EMAIL_DOMAIN}`} />
      </Field>
      <Field id="rb-signin-pw" label="Research Buddy password" hint="The password you created on this site, not your AUST email password.">
        <Input id="rb-signin-pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      {error && <Notice kind="error">{error}</Notice>}
      <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
    </form>
  )
}

function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p className="text-xs text-red-700" role="alert">{error}</p>}
    </div>
  )
}
