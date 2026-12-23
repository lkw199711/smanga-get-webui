import smangaAxios from '@/api'

export type GentlemanAuditMode = 'local' | 'archive'

type LocalAuditResult = {
  summary: {
    checked: number
    incomplete: number
    warnings: number
    withoutCount: number
    errors: number
  }
  details: string[]
}

export type ArchiveAuditBook = {
  name: string
  directory: string
  status: 'matched' | 'fewer' | 'more' | 'unmatched' | 'error'
  archives: number
  localPages?: number
  onlinePages?: number
  metadataUpdated?: boolean
  detail?: string
  chapters?: ArchiveAuditChapter[]
  withoutChapterCount?: number
  chapterLookup?: string
  comparison?: { localPages: number; onlinePages: number; covers: number; unmatchedArchives: string[] }
}

export type ArchiveAuditChapter = {
  archive: string
  localPages: number
  expectedPages?: number
  missingPages: string[]
  detail?: string
  repairId?: string
}

type ArchiveAuditResult = {
  summary: Record<ArchiveAuditBook['status'] | 'metadataUpdated', number>
  books: ArchiveAuditBook[]
  interruption?: string
}

export type GentlemanAuditRun = {
  directory: string
  status: 'running' | 'completed' | 'failed'
  current: number
  total: number
  message: string
  result?: LocalAuditResult | ArchiveAuditResult
}

const endpoints = {
  local: 'tools/gentleman-audit',
  archive: 'tools/gentleman-archive-audit',
}

export async function getGentlemanAudit(mode: GentlemanAuditMode) {
  const { data } = await smangaAxios.get<{ run: GentlemanAuditRun | null }>(endpoints[mode])
  return data.run
}

export async function startGentlemanAudit(
  mode: GentlemanAuditMode, directory: string, source?: string, autoFetchMetadata?: boolean,
) {
  const { data } = await smangaAxios.post<{ run: GentlemanAuditRun }>(endpoints[mode], { directory, source, autoFetchMetadata })
  return data.run
}

export async function repairGentlemanArchiveChapter(id: string) {
  await smangaAxios.post(endpoints.archive + '/repair', { id })
}
