import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Notice } from '@/components/buddy/common'
import { changeAdminPassword } from '@/lib/buddy'

const EMPTY = { current: '', next: '', confirm: '' }

/** Moderators rotate the shared admin password that unlocks moderation. Sign-in itself uses Google. */
export function AdminPasswordCard() {
  const [form, setForm] = useState(EMPTY)
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!form.current) return setMsg({ kind: 'error', text: 'Enter the current admin password.' })
    if (form.next.length < 8) return setMsg({ kind: 'error', text: 'The new admin password must be at least 8 characters.' })
    if (form.next !== form.confirm) return setMsg({ kind: 'error', text: 'The new passwords do not match.' })
    setBusy(true)
    setMsg(null)
    try {
      if (await changeAdminPassword(form.current, form.next)) {
        setForm(EMPTY)
        setMsg({ kind: 'success', text: 'Admin password changed.' })
      } else setMsg({ kind: 'error', text: 'The current admin password is incorrect.' })
    } catch (err) {
      setMsg({ kind: 'error', text: (err as Error).message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Change admin password</CardTitle>
        <CardDescription>The shared password moderators use to unlock moderation. Never use a Google or AUST password here.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-3" noValidate>
          <div className="grid gap-3 sm:grid-cols-3">
            <PasswordField id="admin-pw-current" label="Current admin password" value={form.current} onChange={set('current')} />
            <PasswordField id="admin-pw-new" label="New admin password" value={form.next} onChange={set('next')} />
            <PasswordField id="admin-pw-confirm" label="Confirm new admin password" value={form.confirm} onChange={set('confirm')} />
          </div>
          {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
          <Button type="submit" disabled={busy}>{busy ? 'Changing…' : 'Change admin password'}</Button>
        </form>
      </CardContent>
    </Card>
  )
}

function PasswordField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (e: { target: { value: string } }) => void }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type="password" autoComplete="off" value={value} onChange={onChange} />
    </div>
  )
}
