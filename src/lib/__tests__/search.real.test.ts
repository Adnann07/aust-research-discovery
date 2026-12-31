/** Runs the search engine against the generated real datasets in public/data. */
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_OPTIONS, SearchEngine } from '../search'
import type { Dataset } from '@/types/data'

const dir = resolve(__dirname, '../../../public/data')
const load = (f: string) => JSON.parse(readFileSync(resolve(dir, f), 'utf8'))
const hasData = existsSync(resolve(dir, 'faculty.json'))

describe.skipIf(!hasData)('search over real AUST data', () => {
  let engine: SearchEngine
  let data: Dataset
  beforeAll(() => {
    data = {
      departments: load('departments.json'),
      faculty: load('faculty.json'),
      publications: load('publications.json'),
      projects: load('airg_projects.json'),
      keywords: load('research_keywords.json'),
      relationships: load('research_relationships.json'),
      metadata: load('dataset_metadata.json'),
    }
    engine = new SearchEngine(data)
  })

  const TOPICS: [string, string[]][] = [
    ['Machine Learning', ['CSE']],
    ['Artificial Intelligence', ['CSE']],
    ['Blockchain', []],
    ['Cybersecurity', []],
    ['Computer Vision', ['CSE']],
    ['Biomedical Engineering', []],
    ['Renewable Energy', ['EEE']],
    ['Structural Engineering', ['CE']],
    ['Robotics', []],
    ['Natural Language Processing', ['CSE']],
    ['Sustainable Architecture', []],
    ['Textile Engineering', ['TE']],
  ]

  it.each(TOPICS)('%s returns evidence-backed faculty', (topic, expectDepts) => {
    const { results } = engine.search([topic])
    expect(results.length).toBeGreaterThan(0)
    for (const r of results.slice(0, 10)) {
      expect(r.evidence.length).toBeGreaterThan(0)
      expect(r.relevance).toBeGreaterThan(0)
      expect(r.faculty.profile_url).toMatch(/^https:\/\/(www\.)?aust\.edu\//)
    }
    const depts = new Set(results.slice(0, 15).map((r) => r.faculty.department))
    for (const d of expectDepts) expect(depts.has(d)).toBe(true)
  })

  it('AND is a subset of OR', () => {
    const topics = ['Machine Learning', 'Healthcare']
    const or = engine.search(topics, { ...DEFAULT_OPTIONS, mode: 'OR' }).results
    const and = engine.search(topics, { ...DEFAULT_OPTIONS, mode: 'AND' }).results
    expect(and.length).toBeLessThanOrEqual(or.length)
    const orIds = new Set(or.map((r) => r.faculty.id))
    for (const r of and) {
      expect(orIds.has(r.faculty.id)).toBe(true)
      expect(Object.values(r.topicScores).every((s) => s > 0)).toBe(true)
    }
  })

  it('related-topic toggle expands the query', () => {
    const off = engine.search(['Machine Learning'], { ...DEFAULT_OPTIONS, includeRelated: false })
    const on = engine.search(['Machine Learning'], { ...DEFAULT_OPTIONS, includeRelated: true })
    const related = on.resolved[0].concepts.filter((c) => c.matchType === 'related')
    expect(related.length).toBeGreaterThan(0)
    expect(on.results.length).toBeGreaterThanOrEqual(off.results.length)
  })

  it('tolerates misspellings', () => {
    expect(engine.search(['machine lerning']).results.length).toBeGreaterThan(0)
  })

  it('department filter restricts results', () => {
    const r = engine.search(['Machine Learning'], { ...DEFAULT_OPTIONS, departments: ['EEE'] }).results
    expect(r.every((x) => x.faculty.department === 'EEE')).toBe(true)
  })

  it('every faculty evidence publication is linked to that faculty', () => {
    const pubs = new Map(data.publications.map((p) => [p.id, p]))
    for (const r of engine.search(['Deep Learning', 'Power Systems']).results.slice(0, 20))
      for (const e of r.evidence)
        if (e.kind.startsWith('publication')) expect(pubs.get(e.refId!)!.faculty_ids).toContain(r.faculty.id)
  })
})
