import type { DriveItem } from './api'

export type DriveKindFilter = 'all' | 'folders' | 'files'
export const DRIVE_PAGE_SIZE = 10

export function filterDriveItems(items: DriveItem[], kind: DriveKindFilter) {
  return kind === 'all' ? items : items.filter(item => kind === 'folders' ? item.is_folder : !item.is_folder)
}

export function driveListPage(items: DriveItem[], kind: DriveKindFilter, requestedIndex: number) {
  const filtered = filterDriveItems(items, kind)
  const pageCount = Math.max(1, Math.ceil(filtered.length / DRIVE_PAGE_SIZE))
  const index = Math.max(0, Math.min(requestedIndex, pageCount - 1))
  const start = index * DRIVE_PAGE_SIZE
  return {index, pageCount, total: filtered.length, start: filtered.length ? start + 1 : 0,
    end: Math.min(start + DRIVE_PAGE_SIZE, filtered.length), items: filtered.slice(start, start + DRIVE_PAGE_SIZE)}
}
