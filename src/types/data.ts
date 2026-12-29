export interface Department {
  id: string
  name: string
  code: string
  faculty_group: string
  directory_urls: string[]
  home_url: string
  faculty_count: number
  directory_status: string
}

export interface Faculty {
  id: string
  name: string
  department: string
  designation: string | null
  email: string | null
  emails?: string[]
  profile_url: string
  photo_url?: string | null
  research_interests: string[]
  education: string[]
  achievements: string[]
  external_profiles?: Record<string, string>
  orcid?: string | null
  publication_ids: string[]
  project_ids: string[]
  research_keywords: string[]
  interest_keywords: string[]
  openalex: { author_id: string; match_confidence: string; url: string } | null
  source: string
  collected_at?: string
  last_changed_at?: string
}

export type Verification = 'official' | 'external' | 'manual'

export interface Publication {
  id: string
  title: string
  authors: string[]
  faculty_ids: string[]
  departments: string[]
  abstract: string | null
  abstract_source: string | null
  year: number | null
  venue: string | null
  publisher: string | null
  doi: string | null
  type: string
  url: string | null
  openalex_id: string | null
  project_ids: string[]
  sources: string[]
  source_urls: string[]
  verification: Verification
  match_confidence: string | null
  keywords: string[]
  abstract_keywords: string[]
}

export interface Investigator {
  name: string
  role: string
  designation?: string | null
  department?: string | null
  affiliation?: string | null
  email?: string | null
  is_aust: boolean
  is_student?: boolean
  faculty_id?: string | null
  match_method?: string
}

export interface Project {
  id: string
  project_id: string
  grant_type: 'AIRG' | 'ASRG'
  round?: string | number | null
  round_label?: string | null
  title: string
  description: string | null
  investigators: Investigator[]
  departments: string[]
  duration?: string | null
  duration_months?: number | null
  budget?: string | null
  budget_bdt?: number | null
  expected_outcomes?: string[]
  awarded_date?: string | null
  year?: number | null
  status: string
  faculty_ids: string[]
  source_url: string
  keywords: string[]
  description_keywords: string[]
}

export interface ResearchKeyword {
  id: string
  label: string
  aliases: string[]
  parents: string[]
  children: string[]
  ancestors: string[]
  related: string[]
  faculty_count: number
  publication_count: number
  project_count: number
  interest_faculty_count: number
}

export interface Relationship {
  faculty_id: string
  keyword_id: string
  interests: string[]
  publication_ids: string[]
  abstract_publication_ids: string[]
  project_ids: string[]
  description_project_ids: string[]
  evidence_weight: number
}

export interface DatasetMetadata {
  last_successful_sync: string | null
  last_attempted_sync: string | null
  status: string
  counts: Record<string, number>
  changes: { new_records: number; modified_records: number; removed_records: number }
  scraping_errors: number
  records_flagged_for_review: number
  sources: Record<string, string>
  limitations: string[]
}

export interface Dataset {
  departments: Department[]
  faculty: Faculty[]
  publications: Publication[]
  projects: Project[]
  keywords: ResearchKeyword[]
  relationships: Relationship[]
  metadata: DatasetMetadata
}
