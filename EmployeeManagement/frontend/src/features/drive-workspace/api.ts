import api from '../../services/api'

export type DriveItem = {
  id: string; name: string; mimeType: string; is_folder: boolean; url: string; version?: string
  size?: string; description?: string; modifiedTime?: string; createdTime?: string; trashed?: boolean
  protected: boolean; can_add: boolean; can_edit: boolean; can_rename: boolean; can_trash: boolean; can_download: boolean
  case_category?: { prefix: string; name: string; reference: string } | null
  customer_info?: DriveClientDraft & { memo: string } | null
  can_update_client?: boolean
}
export type DriveCaseType = { prefix: string; name: string }
export type DriveClientDraft = { client_name: string; client_name_kana: string; client_address: string; client_region?: string; case_prefix: string; client_reference?: string }
export type DrivePage = {
  root_id: string; folder: DriveItem; breadcrumbs: { id: string; name: string }[]
  items: DriveItem[]; next_page_token: string | null; observed_at: string; can_write: boolean
  case_types: DriveCaseType[]
}
export type DriveAction = 'create_client' | 'update_client' | 'create_folder' | 'upload' | 'rename' | 'describe' | 'replace' | 'trash' | 'restore'
export type DriveOperation = { id: number; actor_name: string; action: DriveAction; status: string; created_at: string; updated_at: string; before?: Partial<DriveItem> & {ancestor_path?: {id: string; name: string}[]}; result?: {item:DriveItem} }
export type DriveHistoryPage = { operations: DriveOperation[]; next_before_id: number | null }
const base = '/drive-workspace-v2'
export const driveWorkspaceApi = {
  async mfaSettings(signal: AbortSignal) {
    return (await api.get<{enabled:boolean;required:boolean}>('/mfa/settings', {signal})).data
  },
  async clientReference(prefix: string, reference: string | undefined, signal: AbortSignal) {
    return (await api.get<{reference:string;available:boolean;suggested_reference:string}>(`${base}/client-reference`, {
      params: {case_prefix:prefix, ...(reference ? {client_reference:reference} : {})}, signal, timeout:60_000,
    })).data
  },
  async list(folder: string, q: string, trashed: boolean, signal: AbortSignal, page?: string, casePrefix = '') {
    return (await api.get<DrivePage>(base, { params: { folder_id: folder || undefined, q: q || undefined, trashed: trashed ? 1 : 0, page_token: page, ...(casePrefix ? {case_prefix: casePrefix} : {}) }, signal, timeout: 60_000 })).data
  },
  async detail(id: string, signal?: AbortSignal) {
    return (await api.get<{ item: DriveItem }>(`${base}/items/${encodeURIComponent(id)}`, { signal, timeout: 60_000 })).data.item
  },
  async mutate(action: DriveAction, target: string, key: string, fields: { name?: string; description?: string; expected_version?: string } & Partial<DriveClientDraft>, file?: File, otp?: string) {
    const data = new FormData()
    data.append('action', action); data.append('target_id', target); data.append('request_key', key)
    for (const [name, value] of Object.entries(fields)) if (value !== undefined) data.append(name, value)
    if (file) data.append('file', file)
    if (action === 'trash' && otp !== undefined) data.append('otp', otp)
    return (await api.post<{item:DriveItem;operation_id:number}>(`${base}/operations`, data, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120_000 })).data
  },
  async download(id: string, signal?: AbortSignal) {
    return (await api.get<Blob>(`${base}/items/${encodeURIComponent(id)}/download`, { responseType: 'blob', signal, timeout: 120_000 })).data
  },
  async history(signal: AbortSignal, itemId?: string, beforeId?: number | null, action?: DriveAction) {
    return (await api.get<DriveHistoryPage>(`${base}/history`, { params: {item_id: itemId, before_id: beforeId ?? undefined, action}, signal, timeout: 30_000 })).data
  },
}

export function safeDriveUrl(value: string): string | null {
  try { const url = new URL(value); return url.protocol === 'https:' && url.hostname === 'drive.google.com' && !url.port && !url.username && !url.password && /^\/(?:drive\/(?:u\/\d+\/)?folders\/|file\/d\/)[A-Za-z0-9_-]+(?:\/view)?\/?$/.test(url.pathname) ? url.href : null }
  catch { return null }
}

export function driveError(error: unknown): string {
  const data = error as { response?: {status?:number;data?:{message?:string;code?:string;errors?:Record<string,string[]>}} }
  if (data.response?.status === 403 && data.response.data?.code === 'drive_trash_mfa_required') return '削除には二段階認証を有効にしてログインする必要があります。セキュリティ設定を確認してください。'
  if (data.response?.status === 422 && data.response.data?.code === 'drive_trash_otp_invalid') return '認証コードが正しくないか使用済みです。認証アプリの新しい6桁のコードを入力してください。'
  if (data.response?.status === 403) return 'この操作を行う権限がありません。'
  if (data.response?.status === 401) return 'セッションの有効期限が切れました。再度ログインしてください。'
  if (data.response?.status === 413) return 'ファイルサイズがサーバーの上限を超えています。'
  if (data.response?.status === 429) return '操作が集中しています。しばらく待ってから再度お試しください。'
  const message = Object.values(data.response?.data?.errors ?? {}).flat()[0] ?? data.response?.data?.message
  if (message && message.length < 400 && /[\u3040-\u30ff\u3400-\u9fff]/.test(message) && !/SQLSTATE|stack trace|Bearer|access_token|client_secret|\/app\//i.test(message)) return message
  if (data.response?.status === 422) return '入力内容とファイル形式を確認してください。'
  return 'Driveとの通信結果を確認できません。再読み込みしてください。保存直後の場合は、このフォームを閉じずに同じ操作の結果を再確認してください。'
}
