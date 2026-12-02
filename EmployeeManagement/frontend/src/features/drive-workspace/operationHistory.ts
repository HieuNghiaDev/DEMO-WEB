import type { DriveAction, DriveOperation } from './api'

export const driveActionLabels: Record<DriveAction, string> = {
  create_client: '顧客フォルダー作成', create_folder: 'フォルダー作成', upload: 'アップロード',
  update_client: '顧客情報更新',
  rename: '名前変更', describe: '説明更新', replace: 'ファイル更新', trash: 'ゴミ箱へ移動', restore: '復元',
}

export function driveOperationName(operation: DriveOperation): string {
  if (operation.result?.item) return operation.result.item.name
  if (['create_client', 'create_folder', 'upload'].includes(operation.action)) return `保存先：${operation.before?.name ?? '不明'}`
  return operation.before?.name ?? '対象不明'
}

export function driveOperationLocation(operation: DriveOperation): string | null {
  const creating = ['create_client', 'create_folder', 'upload'].includes(operation.action)
  const path = operation.before?.ancestor_path
  if (path?.length) return (creating ? path : path.slice(0, -1)).map(item => item.name).join(' / ') || null
  return creating && operation.result?.item ? operation.before?.name ?? null : null
}

/** Metadata only: a binary replacement is not a document-content comparison. */
export function driveOperationChanges(operation: DriveOperation): {label: string; before?: string; after: string}[] {
  const after = operation.result?.item
  if (operation.status !== 'completed' || !after) return []
  const before = operation.before
  const value = (text?: string) => text || '未設定'
  switch (operation.action) {
    case 'update_client': return [
      {label: 'フォルダー名', before: value(before?.name), after: value(after.name)},
      {label: '顧客情報', before: value(before?.description), after: value(after.description)},
    ]
    case 'rename': return [{label: '名前', before: value(before?.name), after: value(after.name)}]
    case 'describe': return [{label: '説明', before: value(before?.description), after: value(after.description)}]
    case 'replace': return [
      {label: 'バージョン', before: before?.version ?? '不明', after: after.version ?? '不明'},
      {label: 'サイズ', before: before?.size != null ? `${before.size} B` : '不明', after: after.size != null ? `${after.size} B` : '不明'},
    ]
    case 'trash': return [{label: '状態', before: '通常', after: 'ゴミ箱'}]
    case 'restore': return [{label: '状態', before: 'ゴミ箱', after: '通常'}]
    default: return [
      {label: '名前', after: after.name},
      {label: '保存先', after: value(before?.name)},
      ...(after.description ? [{label: '説明', after: after.description}] : []),
    ]
  }
}

export function driveHistoryTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '日時不明' : date.toLocaleString('ja-JP', {timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false})
}
