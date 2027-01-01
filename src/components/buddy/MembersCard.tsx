import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Notice, Spinner } from '@/components/buddy/common'
import { banStudent, isSuperAdmin, listStudentsForAdmin, setStudentModerator, unbanStudent, type AdminStudent } from '@/lib/buddy'

export function MembersCard() {
  const [query, setQuery] = useState('')
  const [rows, setRows] = useState<AdminStudent[] | null>(null)
  const [superAdmin, setSuperAdmin] = useState(false)
  const [error, setError] = useState('')

  const load = async (q: string) => {
    try {
      setRows(await listStudentsForAdmin(q))
    } catch (e) {
      setError((e as Error).message)
      setRows([])
    }
  }
  useEffect(() => {
    void load('')
    isSuperAdmin().then(setSuperAdmin, () => setSuperAdmin(false))
  }, [])

  const act = async (fn: () => Promise<void>) => {
    setError('')
    try { await fn(); await load(query) } catch (e) { setError((e as Error).message) }
  }
  const ban = (s: AdminStudent) => {
    const reason = window.prompt(`Ban ${s.full_name} (${s.institutional_email}) permanently? They will not be able to post, comment or register again. Reason (optional):`, '')
    if (reason !== null) void act(() => banStudent(s.id, reason))
  }

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Members{superAdmin && <span className="ml-2 text-xs font-normal text-muted-foreground">You are the super admin</span>}</CardTitle></CardHeader>
      <CardContent className="space-y-2">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void load(query) }}>
          <Input aria-label="Search members" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name, email or student ID" />
          <Button type="submit" variant="outline">Search</Button>
        </form>
        {error && <Notice kind="error">{error}</Notice>}
        {rows === null ? <Spinner /> : (
          <ul className="divide-y text-sm">
            {rows.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <p className="font-medium">
                    {s.full_name}
                    {s.is_super_admin ? <Badge>Super admin</Badge> : s.is_moderator && <Badge>Moderator</Badge>}
                    {s.is_banned ? <Badge tone="red">Banned</Badge> : s.is_suspended && <Badge tone="red">Suspended</Badge>}
                  </p>
                  <p className="text-xs text-muted-foreground">{s.institutional_email} · {s.student_id} · {s.department}</p>
                </div>
                {!s.is_super_admin && (
                  <span className="flex gap-1">
                    {superAdmin && !s.is_banned && (
                      <Button size="sm" variant="outline" onClick={() => act(() => setStudentModerator(s.id, !s.is_moderator))}>
                        {s.is_moderator ? 'Remove moderator' : 'Make moderator'}
                      </Button>
                    )}
                    {s.is_banned
                      ? <Button size="sm" variant="ghost" onClick={() => act(() => unbanStudent(s.id))}>Unban</Button>
                      : (!s.is_moderator || superAdmin) && <Button size="sm" variant="ghost" className="text-red-700" onClick={() => ban(s)}>Ban</Button>}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          Banned students cannot post, comment or register again with the same email or student ID. Their existing posts stay until you remove them.
          {superAdmin ? ' Moderators you add unlock moderation with the same admin password.' : ' Only the super admin can add or remove moderators.'}
        </p>
      </CardContent>
    </Card>
  )
}

function Badge({ children, tone }: { children: React.ReactNode; tone?: 'red' }) {
  return <span className={`ml-2 rounded px-1.5 py-0.5 text-xs font-normal ${tone === 'red' ? 'bg-red-50 text-red-700' : 'bg-blue-50 text-blue-700'}`}>{children}</span>
}
