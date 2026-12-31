import { createContext, useContext, useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom'
import { Compass, Heart, LayoutList, LogIn, LogOut, PenSquare, Shield, User } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/buddy/common'
import { useBuddyAuth } from '@/hooks/useBuddyAuth'
import { listCategories, type Category } from '@/lib/buddy'
import { cn } from '@/lib/utils'

const CategoriesCtx = createContext<{ categories: Category[]; reload: () => void }>({ categories: [], reload: () => {} })
export const useBuddyCategories = () => useContext(CategoriesCtx)

const PUBLIC_PATH = /^\/buddy(\/topics|\/posts\/[^/]+)?\/?$/

/** Feed, topics and post pages are public; everything else needs a verified member (RLS enforces the same rules). */
export function BuddyLayout() {
  const { loading, verified, profile, signOut } = useBuddyAuth()
  const location = useLocation()
  const [categories, setCategories] = useState<Category[]>([])
  const [tick, setTick] = useState(0)

  useEffect(() => {
    listCategories().then(setCategories).catch(() => setCategories([]))
  }, [verified, tick])

  if (loading) return <Spinner />
  if (!verified && !PUBLIC_PATH.test(location.pathname)) return <Navigate to="/buddy/auth" replace state={{ from: location.pathname }} />

  const links = [
    { to: '/buddy', label: 'Research Feed', icon: LayoutList, end: true },
    { to: '/buddy/topics', label: 'Explore Topics', icon: Compass },
    ...(verified ? [
    { to: '/buddy/mine', label: 'My Posts', icon: PenSquare },
    { to: '/buddy/interests', label: 'My Interests', icon: Heart },
    { to: '/buddy/profile', label: 'My Profile', icon: User },
    ] : []),
    ...(profile?.is_moderator ? [{ to: '/buddy/moderation', label: 'Moderation', icon: Shield }] : []),
  ]

  return (
    <CategoriesCtx.Provider value={{ categories, reload: () => setTick((t) => t + 1) }}>
      <div className="container space-y-5 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
          <nav className="flex flex-wrap gap-1" aria-label="Research Buddy">
            {links.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  cn('flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium', isActive ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-slate-100 hover:text-foreground')
                }
              >
                <Icon className="h-4 w-4" /> {label}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            {verified ? (
              <>
                <span className="hidden sm:inline">{profile?.full_name}</span>
                <Button variant="ghost" size="sm" onClick={() => void signOut()}><LogOut className="h-4 w-4" /> Sign out</Button>
              </>
            ) : (
              <Button asChild size="sm"><Link to="/buddy/auth" state={{ from: location.pathname }}><LogIn className="h-4 w-4" /> Sign in to join</Link></Button>
            )}
          </div>
        </div>
        <Outlet />
      </div>
    </CategoriesCtx.Provider>
  )
}
