import { useEffect, useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { MailCheck, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select } from '@/components/ui/textarea'
import { Notice, Spinner } from '@/components/buddy/common'
import { useBuddyAuth } from '@/hooks/useBuddyAuth'
import { supabase } from '@/lib/supabase'
import { BUDDY_DEPARTMENTS, BUDDY_EMAIL_DOMAIN, normalizeBuddyStudentId, normalizeInstitutionalEmail } from '@/lib/buddyConfig'

const RESEND_SECONDS = 60

export function BuddyAuthPage() {
  const { configured, loading, session, verified, profile, signOut } = useBuddyAuth()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/buddy'
  const [tab, setTab] = useState('register')
  const [pendingEmail, setPendingEmail] = useState<string | null>(null)

  if (!configured) return <div className="mx-auto max-w-lg"><Notice kind="error">Research Buddy is not configured on this deployment.</Notice></div>
  if (loading) return <Spinner />
  if (verified) return <Navigate to={from} replace />

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <div className="text-center">
        <Users className="mx-auto h-10 w-10 text-primary" />
        <h1 className="mt-2 text-2xl font-bold">Research Buddy Network</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Find AUST students to research with. Open to verified AUST students only; all discussion happens in public comment threads.
        </p>
      </div>

      {session && session.user.email_confirmed_at && !profile && (
        <Notice kind="error">
          Your email is verified, but no Research Buddy profile exists for this account. Register again with your student details, or contact the site administrators.{' '}
          <button className="underline" onClick={() => void signOut()}>Sign out</button>
        </Notice>
      )}
      {profile?.is_suspended && <Notice kind="error">This account has been suspended from Research Buddy by a moderator.</Notice>}

      {pendingEmail ? (
        <VerifyStep email={pendingEmail} onBack={() => setPendingEmail(null)} />
      ) : (
        <Card>
          <CardContent className="pt-6">
            <Tabs value={tab} onValueChange={setTab}>
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="register">Register</TabsTrigger>
                <TabsTrigger value="signin">Sign in</TabsTrigger>
              </TabsList>
              <TabsContent value="register"><RegisterForm onSent={setPendingEmail} /></TabsContent>
              <TabsContent value="signin"><SignInForm onSent={setPendingEmail} /></TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      )}
      <p className="text-center text-xs text-muted-foreground">
        Your student ID and email are used only to verify you and are never shown to other students.
      </p>
    </div>
  )
}

/** Sends the email link back to the page that asked for sign-in (React Router keeps navigation state in history.state.usr). */
function redirectUrl() {
  const from = (window.history.state?.usr as { from?: unknown } | null)?.from
  return `${window.location.origin}${typeof from === 'string' && from.startsWith('/buddy') ? from : '/buddy'}`
}

function authErrorMessage(err: { message?: string; status?: number } | null) {
  const msg = err?.message ?? 'Could not send the verification email.'
  if (/rate limit|too many/i.test(msg)) return 'Too many verification emails were requested. Please wait a while and try again.'
  if (/signups not allowed|user not found/i.test(msg)) return 'No verified Research Buddy account uses this email. Register first.'
  return msg
}

function RegisterForm({ onSent }: { onSent: (email: string) => void }) {
  const [form, setForm] = useState({ fullName: '', studentId: '', email: '', department: '', level: '' })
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
    if (!email) errs.email = `Use your AUST institutional email ending in @${BUDDY_EMAIL_DOMAIN}.`
    if (!form.department) errs.department = 'Choose your department.'
    setErrors(errs)
    setError('')
    if (Object.keys(errs).length || !supabase) return
    setBusy(true)
    const { error: err } = await supabase.auth.signInWithOtp({
      email: email!,
      options: {
        shouldCreateUser: true,
        emailRedirectTo: redirectUrl(),
        data: { full_name: form.fullName.trim(), student_id: sid, department: form.department, academic_level: form.level.trim() || null },
      },
    })
    setBusy(false)
    if (err) return setError(authErrorMessage(err))
    onSent(email!)
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-3" noValidate>
      <Field id="rb-name" label="Full name" error={errors.fullName}>
        <Input id="rb-name" autoComplete="name" value={form.fullName} onChange={set('fullName')} maxLength={120} />
      </Field>
      <Field id="rb-sid" label="AUST student ID" error={errors.studentId} hint="Kept private. One ID can be linked to only one account.">
        <Input id="rb-sid" inputMode="numeric" value={form.studentId} onChange={set('studentId')} placeholder="e.g. 200104123" maxLength={20} />
      </Field>
      <Field id="rb-email" label="AUST institutional email" error={errors.email}>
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
      {error && <Notice kind="error">{error}</Notice>}
      <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Sending…' : 'Send verification email'}</Button>
    </form>
  )
}

function SignInForm({ onSent }: { onSent: (email: string) => void }) {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    const norm = normalizeInstitutionalEmail(email)
    if (!norm) return setError(`Use your AUST institutional email ending in @${BUDDY_EMAIL_DOMAIN}.`)
    if (!supabase) return
    setBusy(true)
    const { error: err } = await supabase.auth.signInWithOtp({ email: norm, options: { shouldCreateUser: false, emailRedirectTo: redirectUrl() } })
    setBusy(false)
    if (err) return setError(authErrorMessage(err))
    onSent(norm)
  }
  return (
    <form onSubmit={submit} className="mt-4 space-y-3" noValidate>
      <Field id="rb-signin-email" label="AUST institutional email">
        <Input id="rb-signin-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={`name@${BUDDY_EMAIL_DOMAIN}`} />
      </Field>
      {error && <Notice kind="error">{error}</Notice>}
      <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Sending…' : 'Email me a sign-in link'}</Button>
    </form>
  )
}

function VerifyStep({ email, onBack }: { email: string; onBack: () => void }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [wait, setWait] = useState(RESEND_SECONDS)
  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  async function verify(e: FormEvent) {
    e.preventDefault()
    if (!supabase || !/^\d{6,8}$/.test(code.trim())) return setError('Enter the code from the email.')
    setBusy(true)
    const { error: err } = await supabase.auth.verifyOtp({ email, token: code.trim(), type: 'email' })
    setBusy(false)
    if (err) setError(/expired|invalid/i.test(err.message) ? 'That code is invalid or has expired. Request a new one.' : err.message)
  }

  return (
    <Card>
      <CardHeader>
        <MailCheck className="h-8 w-8 text-primary" />
        <CardTitle>Check your inbox</CardTitle>
        <CardDescription>
          We sent a verification email to <strong>{email}</strong>. Open the link in it on this device, or enter the code if the email contains one.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={verify} className="space-y-3">
          <Field id="rb-code" label="Verification code">
            <Input id="rb-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={8} />
          </Field>
          {error && <Notice kind="error">{error}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>{busy ? 'Verifying…' : 'Verify'}</Button>
            <Button
              type="button"
              variant="outline"
              disabled={wait > 0}
              onClick={async () => {
                setError('')
                const { error: err } = await supabase!.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: redirectUrl() } })
                if (err) setError(authErrorMessage(err))
                setWait(RESEND_SECONDS)
              }}
            >
              {wait > 0 ? `Resend in ${wait}s` : 'Resend email'}
            </Button>
            <Button type="button" variant="ghost" onClick={onBack}>Use a different email</Button>
          </div>
        </form>
      </CardContent>
    </Card>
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
