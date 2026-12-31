import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { moderationUnlocked, type StudentProfile } from '@/lib/buddy'

interface BuddyAuthValue {
  configured: boolean
  loading: boolean
  session: Session | null
  profile: StudentProfile | null
  /** Email confirmed by Supabase and a profile row exists (created server-side on verification). */
  verified: boolean
  refreshProfile: () => Promise<void>
  /** Moderator role plus a current admin-password unlock (enforced server-side by is_moderator()). */
  modUnlocked: boolean
  refreshModeration: () => Promise<void>
  signOut: () => Promise<void>
}

const Ctx = createContext<BuddyAuthValue | null>(null)

export function BuddyAuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<StudentProfile | null>(null)
  const [loading, setLoading] = useState(Boolean(supabase))
  const [modUnlocked, setModUnlocked] = useState(false)

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!supabase || !s?.user.email_confirmed_at) {
      setProfile(null)
      return
    }
    const { data } = await supabase.from('student_profiles').select('*').eq('id', s.user.id).maybeSingle()
    const p = (data as StudentProfile | null) ?? null
    setProfile(p)
    setModUnlocked(p?.is_moderator ? await moderationUnlocked().catch(() => false) : false)
  }, [])

  useEffect(() => {
    if (!supabase) return
    let active = true
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return
      setSession(data.session)
      await loadProfile(data.session)
      if (active) setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s)
      // Defer DB calls out of the auth callback (supabase-js recommendation).
      setTimeout(() => void loadProfile(s), 0)
    })
    return () => {
      active = false
      sub.subscription.unsubscribe()
    }
  }, [loadProfile])

  const value: BuddyAuthValue = {
    configured: Boolean(supabase),
    loading,
    session,
    profile,
    verified: Boolean(session?.user.email_confirmed_at && profile && !profile.is_suspended),
    refreshProfile: () => loadProfile(session),
    modUnlocked,
    refreshModeration: async () => setModUnlocked(Boolean(profile?.is_moderator) && (await moderationUnlocked().catch(() => false))),
    signOut: async () => {
      await supabase?.auth.signOut()
      setProfile(null)
      setModUnlocked(false)
    },
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useBuddyAuth() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useBuddyAuth must be used inside BuddyAuthProvider')
  return v
}
