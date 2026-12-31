import { Link, NavLink, Outlet } from 'react-router-dom'
import { BookOpen, Database, FlaskConical, GraduationCap, LogOut, Network, Search, Users } from 'lucide-react'
import { useData } from '@/hooks/useDataset'
import { useStudent } from '@/hooks/useStudent'
import { maskStudentId } from '@/lib/student'
import { cn, formatDate } from '@/lib/utils'
import { Button } from '@/components/ui/button'

const NAV = [
  { to: '/', label: 'Find Faculty', icon: Search, end: true },
  { to: '/publications', label: 'Publications', icon: BookOpen },
  { to: '/projects', label: 'AIRG / ASRG', icon: FlaskConical },
  { to: '/topics', label: 'Topics', icon: Network },
  { to: '/buddy', label: 'Research Buddy', icon: Users },
  { to: '/about', label: 'Data & Sources', icon: Database },
]

export function Layout() {
  const { data } = useData()
  const { session, signOut } = useStudent()
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b bg-white/90 backdrop-blur">
        <div className="container flex h-16 items-center gap-6">
          <Link to="/" className="flex items-center gap-2 font-semibold text-slate-900">
            <span className="flex h-9 w-9 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <GraduationCap className="h-5 w-5" />
            </span>
            <span className="hidden leading-tight sm:block">
              AUST Research Discovery
              <span className="block text-xs font-normal text-muted-foreground">Ahsanullah University of Science and Technology</span>
            </span>
          </Link>
          <nav className="flex flex-1 items-center gap-1 overflow-x-auto">
            {NAV.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                aria-label={label}
                title={label}
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  cn('flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100', isActive && 'bg-accent text-accent-foreground')
                }
              >
                <Icon className="h-4 w-4" />
                <span className="hidden md:inline">{label}</span>
              </NavLink>
            ))}
          </nav>
          {session && (
            <div className="hidden items-center gap-2 text-xs text-muted-foreground lg:flex">
              <span title={`Remembered on this device until ${formatDate(new Date(session.expiresAt).toISOString())}`}>ID {maskStudentId(session.studentId)}</span>
              <Button variant="ghost" size="icon" onClick={signOut} title="Forget my student ID on this device" aria-label="Forget student ID">
                <LogOut />
              </Button>
            </div>
          )}
        </div>
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <footer className="border-t bg-white">
        <div className="container flex flex-col gap-2 py-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>
            Data collected from publicly available pages on{' '}
            <a className="underline" href="https://www.aust.edu" target="_blank" rel="noreferrer">
              aust.edu
            </a>{' '}
            and enriched with OpenAlex / Crossref metadata. Not an official AUST service.
          </p>
          <p data-testid="last-updated">
            Research data last updated: <strong className="text-slate-700">{formatDate(data?.metadata.last_successful_sync)}</strong>
          </p>
        </div>
      </footer>
    </div>
  )
}
