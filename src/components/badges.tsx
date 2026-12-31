import { BadgeCheck, Globe, UserCheck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import type { Verification } from '@/types/data'

export function VerificationBadge({ v }: { v: Verification | string | undefined }) {
  if (v === 'official')
    return (
      <Badge variant="success" title="Listed on an official AUST web page">
        <BadgeCheck className="h-3 w-3" /> AUST official
      </Badge>
    )
  if (v === 'manual')
    return (
      <Badge variant="purple" title="Manually verified by an administrator">
        <UserCheck className="h-3 w-3" /> Manually verified
      </Badge>
    )
  return (
    <Badge variant="warning" title="From external academic metadata (OpenAlex) linked to this faculty member">
      <Globe className="h-3 w-3" /> External metadata
    </Badge>
  )
}

export function DeptBadge({ code, name }: { code: string; name?: string }) {
  return (
    <Badge variant="secondary" title={name}>
      {code}
    </Badge>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export const TYPE_LABELS: Record<string, string> = {
  journal_article: 'Journal article',
  conference_paper: 'Conference paper',
  book_chapter: 'Book chapter',
  book: 'Book',
  thesis: 'Thesis',
  preprint: 'Preprint',
  other: 'Other',
}
