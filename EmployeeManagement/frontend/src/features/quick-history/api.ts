import api from '../../services/api'

export interface HistoryClient { id: number; name: string; name_kana: string | null }
export interface DriveHistoryClient { id: string; name: string; name_kana: string | null }
export interface QuickHistoryEntry {
  id: number
  client_id: number | null
  client_linked: boolean
  drive_folder_id?: string | null
  client_name: string
  occurred_at: string
  content: string
  author_id: number | null
  author_name: string
  author_employee_code: string | null
  created_at: string
}
export type HistorySort = 'newest' | 'oldest'
export interface HistoryFilters {
  q: string
  author_id: string
  from: string
  to: string
  created_from?: string
  created_to?: string
  sort?: HistorySort
  page: number
  per_page?: number
}
export interface HistoryPage {
  entries: QuickHistoryEntry[]
  authors: { author_id: number; author_name: string }[]
  pagination: { current_page: number; last_page: number; per_page?: number; total: number }
}
export const quickHistoryApi = {
  async list(filters: HistoryFilters, signal: AbortSignal): Promise<HistoryPage> {
    return (await api.get('/quick-history', { params: filters, signal })).data
  },
  async clients(q: string, signal: AbortSignal): Promise<HistoryClient[]> {
    return (await api.get('/quick-history/clients', { params: { q }, signal })).data.clients
  },
  async driveClients(q: string, signal: AbortSignal, pageToken?: string, refresh = false): Promise<{clients: DriveHistoryClient[]; next_page_token: string | null}> {
    return (await api.get('/quick-history/drive-clients', {params: {q, page_token: pageToken, ...(refresh ? {refresh: 1} : {})}, signal, timeout: 20_000})).data
  },
  async create(data: { request_key: string; client_id?: number | null; drive_folder_id?: string | null; client_name: string; occurred_at: string; content: string }): Promise<QuickHistoryEntry> {
    return (await api.post('/quick-history', data, {timeout: 60_000})).data.entry
  },
}

export function driveHistoryCustomerPath(entry: Pick<QuickHistoryEntry, 'drive_folder_id'>): string | null {
  return entry.drive_folder_id && /^[A-Za-z0-9_-]+$/.test(entry.drive_folder_id)
    ? `/drive-workspace-v2?folder=${encodeURIComponent(entry.drive_folder_id)}` : null
}
