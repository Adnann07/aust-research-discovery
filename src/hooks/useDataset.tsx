import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { loadDataset } from '@/lib/data'
import { SearchEngine } from '@/lib/search'
import type { Dataset, Department, Faculty, Project, Publication } from '@/types/data'

interface Ctx {
  data: Dataset | null
  engine: SearchEngine | null
  error: string | null
  faculty: Map<string, Faculty>
  publications: Map<string, Publication>
  projects: Map<string, Project>
  departments: Map<string, Department>
}

const DataContext = createContext<Ctx | null>(null)

export function DataProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Dataset | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    loadDataset().then(setData, (e: Error) => setError(e.message))
  }, [])
  const value = useMemo<Ctx>(
    () => ({
      data,
      error,
      engine: data ? new SearchEngine(data) : null,
      faculty: new Map(data?.faculty.map((f) => [f.id, f]) ?? []),
      publications: new Map(data?.publications.map((p) => [p.id, p]) ?? []),
      projects: new Map(data?.projects.map((p) => [p.id, p]) ?? []),
      departments: new Map(data?.departments.map((d) => [d.id, d]) ?? []),
    }),
    [data, error],
  )
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useData() {
  const ctx = useContext(DataContext)
  if (!ctx) throw new Error('useData must be used inside DataProvider')
  return ctx
}
