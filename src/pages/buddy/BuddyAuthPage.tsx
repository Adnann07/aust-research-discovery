import { useEffect, useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/textarea'
import { Notice, Spinner } from '@/components/buddy/common'
import { useBuddyAuth } from '@/hooks/useBuddyAuth'
import { useStudent } from '@/hooks/useStudent'
import { clearReturnPath, completeRegistration, pendingReturnPath, signInWithGoogle } from '@/lib/buddy'
import { normalizeStudentId } from '@/lib/student'
import { BUDDY_DEPARTMENTS, BUDDY_EMAIL_DOMAIN, BUDDY_UNAUTHORIZED_MESSAGE, normalizeBuddyStudentId, safeBuddyReturnPath } from '@/lib/buddyConfig'

/** Reads an error Supabase Auth appended to the redirect URL (query for PKCE, hash for implicit). */
function oauthErrorFrom(search: string, hash: string): string {
  const q = new URLSearchParams(search)
  const h = new URLSearchParams(hash.replace(/^#/, ''))
  if (!q.get('error') && !h.get('error')) return ''
  const desc = q.get('error_description') ?? h.get('error_description') ?? ''
  if (/exclusively available|domain not allowed/i.test(desc)) return BUDDY_UNAUTHORIZED_MESSAGE
  return `Google sign-in did not complete${desc ? `: ${desc}` : '.'}`
}

export function BuddyAuthPage() {
  const { configured, loading, session, googleVerified, verified, profile, signOut } = useBuddyAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const { session: student } = useStudent()
  const [from] = useState(() => safeBuddyReturnPath((location.state as { from?: string } | null)?.from ?? pendingReturnPath()))
  const [oauthError] = useState(() => oauthErrorFrom(location.search, location.hash))

  useEffect(() => {
    // Drop error parameters from the address bar once they have been read.
    if (oauthError) navigate(location.pathname, { replace: true, state: location.state })
  }, [oauthError, navigate, location.pathname, location.state])

  useEffect(() => {
    if (verified) clearReturnPath()
  }, [verified])

  if (!configured) return <div className="container max-w-lg py-8"><Notice kind="error">Research Buddy is not configured on this deployment.</Notice></div>
  if (loading) return <Spinner />
  if (verified) return <Navigate to={from} replace />

  const needsGoogle = !session || !googleVerified
  return (
    <div className="container max-w-lg space-y-4 py-8">
      <div className="text-center">
        <Users className="mx-auto h-10 w-10 text-primary" />
        <h1 className="mt-2 text-2xl font-bold">Research Buddy Network</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Sign in with your AUST Google account (@{BUDDY_EMAIL_DOMAIN}) to post ideas, comment and find research partners. All discussion
          happens in public comment threads.
        </p>
      </div>

      <Notice kind="info">
        This is an independent student project, not an official AUST website, and it is not affiliated with AUST. You sign in on Google's own
        page, so <strong>this site never sees or stores your password</strong>. We only receive your name and verified email address from Google.
      </Notice>

      {oauthError && <Notice kind="error">{oauthError}</Notice>}
      {session && !googleVerified && (
        <Notice kind="error">
          {profile
            ? `Password sign-in has been replaced by Google sign-in. Continue with the Google account for ${session.user.email} to keep your profile and posts.`
            : BUDDY_UNAUTHORIZED_MESSAGE}{' '}
          <button className="underline" onClick={() => void signOut()}>Sign out</button>
        </Notice>
      )}
      {profile?.is_suspended && <Notice kind="error">This account has been suspended from Research Buddy by a moderator.</Notice>}

      <Card>
        <CardContent className="pt-6">
          {needsGoogle ? (student?.studentId ? <GoogleSignIn from={from} /> : <StudentIdStep />) : !profile ? <CompleteRegistrationForm /> : null}
          {session && googleVerified && (
            <p className="mt-3 text-center text-xs text-muted-foreground">
              Signed in as {session.user.email}.{' '}
              <button type="button" className="underline" onClick={() => void signOut()}>Sign out</button>
            </p>
          )}
        </CardContent>
      </Card>
      <p className="text-center text-xs text-muted-foreground">
        Your student ID and email are never shown to other students.
      </p>
    </div>
  )
}

function GoogleSignIn({ from }: { from: string }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function start() {
    setBusy(true)
    setError('')
    try {
      await signInWithGoogle(from)
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }
  return (
    <div className="space-y-3">
      <Button type="button" className="w-full" onClick={() => void start()} disabled={busy}>
        <GoogleMark /> {busy ? 'Opening Google…' : 'Continue with Google'}
      </Button>
      <p className="text-center text-xs text-muted-foreground">Only @{BUDDY_EMAIL_DOMAIN} Google accounts can join. New here? The same button creates your account.</p>
      {error && <Notice kind="error">{error}</Notice>}
    </div>
  )
}

/** Visitors who skipped the entry popup must give their student ID before they can sign in with Google. */
function StudentIdStep() {
  const { register } = useStudent()
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    const id = normalizeStudentId(value)
    if (!id) return setError('Enter your AUST student ID: digits only, up to 19.')
    setBusy(true)
    await register(id)
    setBusy(false)
  }
  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      <p className="text-sm">You're browsing as a visitor. Enter your AUST student ID first, then sign in with your @{BUDDY_EMAIL_DOMAIN} Google account.</p>
      <Field id="rb-gate-sid" label="AUST student ID" error={error}>
        <Input id="rb-gate-sid" inputMode="numeric" autoComplete="off" value={value} onChange={(e) => { setValue(e.target.value); setError('') }} placeholder="e.g. 200104123" />
      </Field>
      <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Saving…' : 'Continue'}</Button>
    </form>
  )
}

function CompleteRegistrationForm() {
  const { session, refreshProfile } = useBuddyAuth()
  const { session: student } = useStudent()
  const meta = (session?.user.user_metadata ?? {}) as { full_name?: string; name?: string }
  const [form, setForm] = useState({ fullName: meta.full_name ?? meta.name ?? '', studentId: student?.studentId ?? '', department: '', level: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    const errs: Record<string, string> = {}
    const sid = normalizeBuddyStudentId(form.studentId)
    if (form.fullName.trim().length < 2) errs.fullName = 'Enter your full name.'
    if (!sid) errs.studentId = 'Enter your AUST student ID: digits only, up to 19.'
    if (!form.department) errs.department = 'Choose your department.'
    setErrors(errs)
    setError('')
    if (Object.keys(errs).length) return
    setBusy(true)
    try {
      await completeRegistration({ fullName: form.fullName.trim(), studentId: sid!, department: form.department, level: form.level.trim() || null })
      await refreshProfile()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      <p className="text-sm">Signed in as <strong>{session?.user.email}</strong>. Add your student details once to finish joining.</p>
      <Field id="rb-name" label="Full name" error={errors.fullName}>
        <Input id="rb-name" autoComplete="name" value={form.fullName} onChange={set('fullName')} maxLength={120} />
      </Field>
      <Field id="rb-sid" label="AUST student ID" error={errors.studentId} hint="Kept private. One ID can be linked to only one account.">
        <Input id="rb-sid" inputMode="numeric" value={form.studentId} onChange={set('studentId')} placeholder="e.g. 200104123" />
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
      <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Saving…' : 'Join Research Buddy'}</Button>
    </form>
  )
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className="h-4 w-4 rounded-sm bg-white p-px">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17z" />
      <path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.7l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.6 42.6 14.6 48 24 48z" />
    </svg>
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
