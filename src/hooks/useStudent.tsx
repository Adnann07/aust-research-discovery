import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { clearSession, getSession, registerStudent, saveSession, type StudentSession } from '@/lib/student'

interface Ctx {
  session: StudentSession | null
  register: (id: string) => Promise<void>
  continueAsVisitor: () => void
  signOut: () => void
}

const StudentContext = createContext<Ctx | null>(null)

export function StudentProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<StudentSession | null>(() => getSession())
  useEffect(() => {
    if (!session) return
    const t = setTimeout(() => setSession(getSession()), Math.max(0, session.expiresAt - Date.now()) + 1000)
    return () => clearTimeout(t)
  }, [session])
  const register = useCallback(async (id: string) => {
    const tracked = await registerStudent(id)
    setSession(saveSession(id, tracked))
  }, [])
  const continueAsVisitor = useCallback(() => setSession(saveSession(null, false)), [])
  const signOut = useCallback(() => {
    clearSession()
    setSession(null)
  }, [])
  return <StudentContext.Provider value={{ session, register, continueAsVisitor, signOut }}>{children}</StudentContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useStudent() {
  const ctx = useContext(StudentContext)
  if (!ctx) throw new Error('useStudent must be used inside StudentProvider')
  return ctx
}
