/** Yükleme taslağının denetim listesi: her kural "tamam", "bak" ya da "henüz yazılmadı". */
import { draftAudit, type DraftFinding } from './analysis'
import { hashtagReport } from './draft'

export type CheckId = 'title' | 'caps' | 'intro' | 'chapters' | 'links' | 'tags' | 'repeatedTags' | 'hashtags'
export interface DraftCheck {
  id: CheckId
  state: 'ok' | 'warn' | 'wait'
  /** Kurala takılan bulgular; "bak" durumunun kanıtı. */
  findings: DraftFinding[]
}

const FINDING: Record<DraftFinding['id'], CheckId> = {
  longTitle: 'title', overLimit: 'title', capsWords: 'caps', emptyIntro: 'intro', chapters: 'chapters', links: 'links', longTags: 'tags', repeatedTags: 'repeatedTags'
}
/** Uygulanamayan satır (bölüm ya da bağlantı yokken) yalnız bulgu varsa görünür. */
const OPTIONAL: CheckId[] = ['chapters', 'links']

export function draftChecklist(title: string, description: string, tags: string[]): DraftCheck[] {
  const findings = draftAudit(title, description, tags)
  const marks = hashtagReport(title, description)
  const filled: Record<CheckId, boolean> = {
    title: !!title.trim(), caps: !!title.trim(), intro: !!description.trim(), chapters: !!description.trim(), links: !!description.trim(),
    tags: tags.length > 0, repeatedTags: tags.length > 0, hashtags: !!(title.trim() || description.trim())
  }
  return (Object.keys(filled) as CheckId[]).flatMap((id): DraftCheck[] => {
    const mine = findings.filter((f) => FINDING[f.id] === id)
    const warn = mine.length > 0 || (id === 'hashtags' && (marks.tooMany || marks.repeated.length > 0))
    if (OPTIONAL.includes(id) && !warn) return []
    return [{ id, state: warn ? 'warn' : filled[id] ? 'ok' : 'wait', findings: mine }]
  })
}
