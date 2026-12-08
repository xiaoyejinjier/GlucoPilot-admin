/** 媒体素材列表：用途过滤、关键词与前端分页（接口仍为全量）。 */

export const MANAGED_CMS_PURPOSES = ['news', 'news-video'] as const

export type ManagedCmsPurpose = (typeof MANAGED_CMS_PURPOSES)[number]
export type CmsListPurpose = 'all' | ManagedCmsPurpose

export interface CmsMediaListRow {
  id: number
  name: string
  bizType: string
  uploader?: string
  url?: string
}

export function isManagedPurpose(purpose: string): purpose is ManagedCmsPurpose {
  return (MANAGED_CMS_PURPOSES as readonly string[]).includes(purpose)
}

export function filterMediaRows<T extends CmsMediaListRow>(
  rows: T[],
  opts: { purpose?: CmsListPurpose; keyword?: string } = {}
): T[] {
  const purpose = opts.purpose || 'all'
  const keyword = (opts.keyword || '').trim().toLowerCase()
  return rows.filter((row) => {
    if (!isManagedPurpose(row.bizType)) return false
    if (purpose !== 'all' && row.bizType !== purpose) return false
    if (!keyword) return true
    const haystack = [String(row.id), row.name, row.uploader || '', row.url || '']
      .join(' ')
      .toLowerCase()
    return haystack.includes(keyword)
  })
}

export function paginateRows<T>(
  rows: T[],
  pageNum: number,
  pageSize: number
): { pageNum: number; pageSize: number; total: number; records: T[] } {
  const size = Math.max(1, Math.floor(pageSize) || 10)
  const total = rows.length
  const maxPage = Math.max(1, Math.ceil(total / size) || 1)
  const current = Math.min(Math.max(1, Math.floor(pageNum) || 1), maxPage)
  const start = (current - 1) * size
  return {
    pageNum: current,
    pageSize: size,
    total,
    records: rows.slice(start, start + size)
  }
}
