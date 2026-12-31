import type { Dataset } from '@/types/data'

const FILES = {
  departments: 'departments.json',
  faculty: 'faculty.json',
  publications: 'publications.json',
  projects: 'airg_projects.json',
  keywords: 'research_keywords.json',
  relationships: 'research_relationships.json',
  metadata: 'dataset_metadata.json',
} as const

let cache: Promise<Dataset> | null = null

export function loadDataset(base = `${import.meta.env.BASE_URL}data/`): Promise<Dataset> {
  if (!cache) {
    cache = Promise.all(
      Object.entries(FILES).map(async ([key, file]) => {
        const res = await fetch(base + file)
        if (!res.ok) throw new Error(`Failed to load ${file} (${res.status})`)
        return [key, await res.json()] as const
      }),
    )
      .then((entries) => Object.fromEntries(entries) as unknown as Dataset)
      .catch((err) => {
        cache = null
        throw err
      })
  }
  return cache
}
