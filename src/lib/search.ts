import Fuse from 'fuse.js'
import { SEARCH_WEIGHTS as W } from './searchConfig'
import type { Dataset, Faculty, Project, Publication, ResearchKeyword } from '@/types/data'

export type MatchType = 'exact' | 'concept' | 'child' | 'fuzzy' | 'related'
export type EvidenceKind = 'interest' | 'project' | 'projectDescription' | 'publicationTitle' | 'publicationAbstract'
export type SearchMode = 'AND' | 'OR'

export interface Evidence {
  kind: EvidenceKind
  topic: string
  matchType: MatchType
  matchedConcept?: string
  text: string
  url?: string | null
  refId?: string
  year?: number | null
  verification?: string
}

export interface FacultyResult {
  faculty: Faculty
  score: number
  relevance: number
  topicScores: Record<string, number>
  evidence: Evidence[]
  counts: Record<'interests' | 'publications' | 'projects', number>
}

export interface ResolvedTopic {
  input: string
  concepts: { id: string; label: string; matchType: MatchType }[]
  phrases: string[]
}

export interface SearchOptions {
  mode: SearchMode
  includeRelated: boolean
  departments: string[]
  evidence: { interests: boolean; publications: boolean; projects: boolean }
}

export const DEFAULT_OPTIONS: SearchOptions = {
  mode: 'OR',
  includeRelated: false,
  departments: [],
  evidence: { interests: true, publications: true, projects: true },
}

export const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9+#]+/g, ' ')
    .trim()

const STOP = new Set(['and', 'or', 'of', 'in', 'the', 'for', 'on', 'with', 'a', 'an', 'to', 'using', 'based'])

function phraseRegex(phrase: string): RegExp {
  const words = normalize(phrase).split(' ').filter(Boolean)
  const esc = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return new RegExp(`(^| )${esc.join(' ')}(s|es)?( |$)`)
}

export function parseTopics(raw: string): string[] {
  return raw
    .split(/[,;\n]|\s+\+\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 1)
}

export class SearchEngine {
  private keywordById = new Map<string, ResearchKeyword>()
  private aliasToConcept = new Map<string, string>()
  private fuse: Fuse<{ id: string; term: string }>
  private facultyById = new Map<string, Faculty>()
  private pubById = new Map<string, Publication>()
  private projById = new Map<string, Project>()
  private relByConcept = new Map<string, Dataset['relationships']>()
  private normInterests = new Map<string, string[]>()
  private normPubTitle = new Map<string, string>()
  private normPubAbstract = new Map<string, string>()
  private normProjTitle = new Map<string, string>()
  private normProjDesc = new Map<string, string>()
  private currentYear = new Date().getFullYear()

  constructor(private data: Dataset) {
    const terms: { id: string; term: string }[] = []
    for (const k of data.keywords) {
      this.keywordById.set(k.id, k)
      for (const t of [k.label, ...k.aliases]) {
        this.aliasToConcept.set(normalize(t), k.id)
        terms.push({ id: k.id, term: t })
      }
    }
    this.fuse = new Fuse(terms, { keys: ['term'], threshold: W.fuzzyThreshold, includeScore: true, ignoreLocation: true, minMatchCharLength: 3 })
    for (const f of data.faculty) {
      this.facultyById.set(f.id, f)
      this.normInterests.set(f.id, f.research_interests.map(normalize))
    }
    for (const p of data.publications) {
      this.pubById.set(p.id, p)
      this.normPubTitle.set(p.id, normalize(p.title))
      if (p.abstract) this.normPubAbstract.set(p.id, normalize(p.abstract))
    }
    for (const p of data.projects) {
      this.projById.set(p.id, p)
      this.normProjTitle.set(p.id, normalize(p.title))
      if (p.description) this.normProjDesc.set(p.id, normalize(p.description))
    }
    for (const r of data.relationships) {
      const list = this.relByConcept.get(r.keyword_id) ?? []
      list.push(r)
      this.relByConcept.set(r.keyword_id, list)
    }
  }

  keyword(id: string) {
    return this.keywordById.get(id)
  }

  /** Map a free-text topic to taxonomy concepts (exact alias, then fuzzy) and expand to children / related. */
  resolveTopic(input: string, includeRelated: boolean): ResolvedTopic {
    const norm = normalize(input)
    const concepts: ResolvedTopic['concepts'] = []
    const seen = new Set<string>()
    const add = (id: string, matchType: MatchType) => {
      if (seen.has(id)) return
      const k = this.keywordById.get(id)
      if (!k) return
      seen.add(id)
      concepts.push({ id, label: k.label, matchType })
    }
    const exact = this.aliasToConcept.get(norm)
    if (exact) add(exact, 'concept')
    else if (norm.length >= 4) {
      for (const hit of this.fuse.search(input, { limit: 3 })) {
        if ((hit.score ?? 1) <= W.fuzzyThreshold * 0.6) add(hit.item.id, 'fuzzy')
      }
    }
    const roots = [...concepts]
    const queue = roots.map((c) => c.id)
    while (queue.length) {
      const id = queue.shift()!
      for (const child of this.keywordById.get(id)?.children ?? []) {
        if (!seen.has(child)) {
          add(child, 'child')
          queue.push(child)
        }
      }
    }
    if (includeRelated) for (const r of roots) for (const rel of this.keywordById.get(r.id)?.related ?? []) add(rel, 'related')
    const phrases = [input]
    for (const r of roots) {
      const k = this.keywordById.get(r.id)!
      phrases.push(k.label, ...k.aliases)
    }
    return { input, concepts, phrases: [...new Set(phrases.map(normalize).filter((p) => p.length > 1 && !STOP.has(p)))] }
  }

  private scoreTopic(topic: ResolvedTopic, opts: SearchOptions) {
    // facultyId -> evidence list for this topic
    const byFaculty = new Map<string, Evidence[]>()
    const push = (fid: string, ev: Evidence) => {
      const list = byFaculty.get(fid) ?? []
      if (!list.some((e) => e.kind === ev.kind && (e.refId ?? e.text) === (ev.refId ?? ev.text))) list.push(ev)
      else {
        const old = list.find((e) => e.kind === ev.kind && (e.refId ?? e.text) === (ev.refId ?? ev.text))!
        if (W.match[ev.matchType] > W.match[old.matchType]) Object.assign(old, ev)
      }
      byFaculty.set(fid, list)
    }
    // 1. concept-based evidence from the precomputed relationship index
    for (const c of topic.concepts) {
      for (const r of this.relByConcept.get(c.id) ?? []) {
        if (opts.evidence.interests)
          for (const text of r.interests) push(r.faculty_id, { kind: 'interest', topic: topic.input, matchType: c.matchType, matchedConcept: c.label, text })
        if (opts.evidence.publications) {
          for (const pid of r.publication_ids) this.pubEvidence(push, r.faculty_id, pid, 'publicationTitle', topic.input, c.matchType, c.label)
          for (const pid of r.abstract_publication_ids) this.pubEvidence(push, r.faculty_id, pid, 'publicationAbstract', topic.input, c.matchType, c.label)
        }
        if (opts.evidence.projects) {
          for (const pid of r.project_ids) this.projEvidence(push, r.faculty_id, pid, 'project', topic.input, c.matchType, c.label)
          for (const pid of r.description_project_ids) this.projEvidence(push, r.faculty_id, pid, 'projectDescription', topic.input, c.matchType, c.label)
        }
      }
    }
    // 2. literal phrase matching (covers topics outside the taxonomy, e.g. "LoRa" or "jute")
    const literal = phraseRegex(topic.input)
    if (normalize(topic.input).length >= 2) {
      if (opts.evidence.interests)
        for (const [fid, list] of this.normInterests)
          list.forEach((n, i) => {
            if (literal.test(n)) push(fid, { kind: 'interest', topic: topic.input, matchType: 'exact', text: this.facultyById.get(fid)!.research_interests[i] })
          })
      if (opts.evidence.publications)
        for (const [pid, title] of this.normPubTitle) {
          const inTitle = literal.test(title)
          const inAbs = !inTitle && literal.test(this.normPubAbstract.get(pid) ?? '')
          if (inTitle || inAbs)
            for (const fid of this.pubById.get(pid)!.faculty_ids)
              this.pubEvidence(push, fid, pid, inTitle ? 'publicationTitle' : 'publicationAbstract', topic.input, 'exact')
        }
      if (opts.evidence.projects)
        for (const [pid, title] of this.normProjTitle) {
          const inTitle = literal.test(title)
          const inDesc = !inTitle && literal.test(this.normProjDesc.get(pid) ?? '')
          if (inTitle || inDesc)
            for (const fid of this.projById.get(pid)!.faculty_ids) this.projEvidence(push, fid, pid, inTitle ? 'project' : 'projectDescription', topic.input, 'exact')
        }
    }
    const scores = new Map<string, number>()
    for (const [fid, evs] of byFaculty) {
      const per: Record<EvidenceKind, number> = { interest: 0, project: 0, projectDescription: 0, publicationTitle: 0, publicationAbstract: 0 }
      for (const e of evs) {
        let s = W[e.kind] * W.match[e.matchType]
        if ((e.kind === 'publicationTitle' || e.kind === 'publicationAbstract') && e.year && this.currentYear - e.year <= W.recentYears) s *= 1 + W.recentPublicationBonus
        per[e.kind] += s
      }
      let total = 0
      for (const k of Object.keys(per) as EvidenceKind[]) total += Math.min(per[k], W.caps[k])
      scores.set(fid, total)
    }
    return { scores, byFaculty }
  }

  private pubEvidence(push: (fid: string, e: Evidence) => void, fid: string, pid: string, kind: EvidenceKind, topic: string, matchType: MatchType, concept?: string) {
    const p = this.pubById.get(pid)
    if (!p) return
    push(fid, { kind, topic, matchType, matchedConcept: concept, text: p.title, url: p.url, refId: pid, year: p.year, verification: p.verification })
  }

  private projEvidence(push: (fid: string, e: Evidence) => void, fid: string, pid: string, kind: EvidenceKind, topic: string, matchType: MatchType, concept?: string) {
    const p = this.projById.get(pid)
    if (!p) return
    push(fid, { kind, topic, matchType, matchedConcept: concept, text: `${p.grant_type} ${p.project_id}: ${p.title}`, url: p.source_url, refId: pid, year: p.year })
  }

  search(topics: string[], opts: SearchOptions = DEFAULT_OPTIONS): { results: FacultyResult[]; resolved: ResolvedTopic[] } {
    const resolved = topics.map((t) => this.resolveTopic(t, opts.includeRelated))
    if (!resolved.length) return { results: [], resolved }
    const perTopic = resolved.map((t) => this.scoreTopic(t, opts))
    const candidates = new Set<string>()
    perTopic.forEach((t) => t.scores.forEach((_, fid) => candidates.add(fid)))
    const results: FacultyResult[] = []
    for (const fid of candidates) {
      const f = this.facultyById.get(fid)
      if (!f) continue
      if (opts.departments.length && !opts.departments.includes(f.department)) continue
      const topicScores: Record<string, number> = {}
      let matched = 0
      let score = 0
      perTopic.forEach((t, i) => {
        const s = t.scores.get(fid) ?? 0
        topicScores[resolved[i].input] = s
        if (s > 0) matched++
        score += s
      })
      if (opts.mode === 'AND' && matched < resolved.length) continue
      if (opts.mode === 'OR' && resolved.length > 1) score *= 1 + 0.5 * ((matched - 1) / (resolved.length - 1))
      const evidence = perTopic.flatMap((t) => t.byFaculty.get(fid) ?? [])
      evidence.sort((a, b) => W[b.kind] * W.match[b.matchType] - W[a.kind] * W.match[a.matchType] || (b.year ?? 0) - (a.year ?? 0))
      const uniq = (kinds: EvidenceKind[]) => new Set(evidence.filter((e) => kinds.includes(e.kind)).map((e) => e.refId ?? e.text)).size
      results.push({
        faculty: f,
        score,
        relevance: 0,
        topicScores,
        evidence,
        counts: { interests: uniq(['interest']), publications: uniq(['publicationTitle', 'publicationAbstract']), projects: uniq(['project', 'projectDescription']) },
      })
    }
    results.sort((a, b) => b.score - a.score || a.faculty.name.localeCompare(b.faculty.name))
    const max = results[0]?.score || 1
    for (const r of results) r.relevance = Math.max(1, Math.round((r.score / max) * 100))
    return { results, resolved }
  }

  /** Concepts related to the resolved topics, ranked by how many faculty work on them. */
  relatedTopics(resolved: ResolvedTopic[], limit = 12): ResearchKeyword[] {
    const exclude = new Set(resolved.flatMap((r) => r.concepts.filter((c) => c.matchType !== 'related').map((c) => c.id)))
    const ids = new Set<string>()
    for (const r of resolved)
      for (const c of r.concepts) {
        if (c.matchType === 'child') continue
        const k = this.keywordById.get(c.id)
        k?.related.forEach((x) => ids.add(x))
        k?.parents.forEach((x) => ids.add(x))
        k?.children.forEach((x) => ids.add(x))
      }
    return [...ids]
      .filter((id) => !exclude.has(id) || resolved.every((r) => r.concepts.find((c) => c.id === id)?.matchType !== 'concept'))
      .map((id) => this.keywordById.get(id)!)
      .filter((k) => k && k.faculty_count > 0 && !resolved.some((r) => r.concepts.some((c) => c.id === k.id && c.matchType !== 'child')))
      .sort((a, b) => b.faculty_count - a.faculty_count)
      .slice(0, limit)
  }

  suggest(prefix: string, limit = 8): ResearchKeyword[] {
    const n = normalize(prefix)
    if (n.length < 2) return []
    const starts = this.data.keywords.filter((k) => k.faculty_count > 0 && [k.label, ...k.aliases].some((t) => normalize(t).startsWith(n)))
    const fuzzy = n.length >= 3 ? this.fuse.search(prefix, { limit: 10 }).map((h) => this.keywordById.get(h.item.id)!) : []
    const out: ResearchKeyword[] = []
    for (const k of [...starts.sort((a, b) => b.faculty_count - a.faculty_count), ...fuzzy]) if (k && k.faculty_count > 0 && !out.includes(k)) out.push(k)
    return out.slice(0, limit)
  }
}
