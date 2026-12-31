import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Notice } from '@/components/buddy/common'
import { useBuddyAuth } from '@/hooks/useBuddyAuth'
import { changePassword } from '@/lib/buddy'

const EMPTY = { current: '', next: '', confirm: '' }

export function ChangePasswordCard() {
  const { session, profile } = useBuddyAuth()
  const isMod = Boolean(profile?.is_moderator)
  const [form, setForm] = useState(EMPTY)
  const [alsoAdmin, setAlsoAdmin] = useState(true)
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || !session?.user.email) return
    if (!form.current) return setMsg({ kind: 'error', text: 'Enter your current password.' })
    if (form.next.length < 8) return setMsg({ kind: 'error', text: 'The new password must be at least 8 characters.' })
    if (form.next !== form.confirm) return setMsg({ kind: 'error', text: 'The new passwords do not match.' })
    if (form.next === form.current) return setMsg({ kind: 'error', text: 'Choose a password different from the current one.' })
    setBusy(true)
    setMsg(null)
    try {
      await changePassword(session.user.email, form.current, form.next, isMod && alsoAdmin)
      setForm(EMPTY)
      setMsg({ kind: 'success', text: isMod && alsoAdmin ? 'Password changed. Use the new password to sign in and to unlock moderation.' : 'Password changed.' })
    } catch (err) {
      setMsg({ kind: 'error', text: (err as Error).message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Change password</CardTitle>
        <CardDescription>You stay signed in after changing it.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-3" noValidate>
          <div className="grid gap-3 sm:grid-cols-3">
            <PasswordField id="pw-current" label="Current password" value={form.current} onChange={set('current')} autoComplete="current-password" />
            <PasswordField id="pw-new" label="New password" value={form.next} onChange={set('next')} autoComplete="new-password" />
            <PasswordField id="pw-confirm" label="Confirm new password" value={form.confirm} onChange={set('confirm')} autoComplete="new-password" />
          </div>
          {isMod && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5" checked={alsoAdmin} onChange={(e) => setAlsoAdmin(e.target.checked)} />
              Also make it the admin password used to unlock moderation (your current password must be the admin password)
            </label>
          )}
          {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
          <Button type="submit" disabled={busy}>{busy ? 'Changing…' : 'Change password'}</Button>
        </form>
      </CardContent>
    </Card>
  )
}

function PasswordField({ id, label, value, onChange, autoComplete }: {
  id: string; label: string; value: string; onChange: (e: { target: { value: string } }) => void; autoComplete: string
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type="password" autoComplete={autoComplete} value={value} onChange={onChange} />
    </div>
  )
}
