import { useState, type FormEvent, type ReactNode } from 'react'
import { GraduationCap, Loader2, ShieldCheck } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useStudent } from '@/hooks/useStudent'
import { normalizeStudentId, SESSION_DAYS } from '@/lib/student'

export function StudentGate({ children }: { children: ReactNode }) {
  const { session, register, continueAsVisitor } = useStudent()
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const id = normalizeStudentId(value)
    if (!id) {
      setError('Enter your AUST student ID using digits only (up to 19), e.g. 200104123')
      return
    }
    setBusy(true)
    await register(id)
    setBusy(false)
  }

  return (
    <>
      {children}
      <Dialog open={!session}>
        <DialogContent onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()} aria-describedby="gate-desc">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <GraduationCap className="h-6 w-6" />
          </div>
          <DialogTitle>Welcome to Austify</DialogTitle>
          <DialogDescription id="gate-desc">
            An independent student project for finding AUST research supervisors. It is not an official AUST website and is not affiliated
            with AUST. Enter your student ID (no password needed) so we can count weekly usage, or continue as a visitor. You will not be asked again on this device
            for {SESSION_DAYS} days.
          </DialogDescription>
          <form onSubmit={submit} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="student-id">Student ID</Label>
              <Input
                id="student-id"
                inputMode="numeric"
                autoComplete="off"
                placeholder="e.g. 200104123"
                value={value}
                onChange={(e) => {
                  setValue(e.target.value)
                  setError(null)
                }}
                aria-invalid={!!error}
              />
              {error && <p className="text-xs text-destructive">{error}</p>}
            </div>
            <Button type="submit" className="w-full" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              Continue
            </Button>
            <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={continueAsVisitor}>
              I'm a visitor
            </Button>
          </form>
          <p className="flex gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
            Only a one-way keyed hash of your ID is stored server-side to count weekly usage. Records are deleted after {SESSION_DAYS} days and
            no individual data is shown publicly.
          </p>
        </DialogContent>
      </Dialog>
    </>
  )
}
