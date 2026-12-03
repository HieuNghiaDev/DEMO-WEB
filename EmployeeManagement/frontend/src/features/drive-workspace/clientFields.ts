import type { DriveCaseType, DriveClientDraft } from './api'

export const emptyDriveClient: DriveClientDraft = { client_name: '', client_name_kana: '', client_address: '', case_prefix: '' }
export const normalizeKana = (value: string) =>
  value
    .normalize('NFKC')
    .replace(/[ぁ-ゖ]/g, char => String.fromCharCode(char.charCodeAt(0) + 0x60))
    .replace(/[−‐－-]/g, 'ー')
    .trim()
export function driveClientRegion(draft: Pick<DriveClientDraft, 'client_address' | 'client_region'>): string {
  if (draft.client_region?.trim()) return draft.client_region.trim()
  const match = draft.client_address.trim().match(/^(北海道|東京都|(?:京都|大阪)府|(?:神奈川|和歌山|鹿児島|[一-龯]{2})県)/u)
  return match ? (match[1] === '北海道' ? '北海道' : match[1].slice(0, -1)) : ''
}

export function driveClientFolderPreview(draft: DriveClientDraft, types: DriveCaseType[]): string {
  const type = types.find(type => type.prefix === draft.case_prefix)?.name ?? '案件種別'
  const kana = normalizeKana(draft.client_name_kana).replace(/[ \u3000]+/g, ' ') || 'フリガナ'
  return `${kana}（${driveClientRegion(draft) || '地域'}・${type}）・${draft.client_reference?.trim().toUpperCase() || `${draft.case_prefix || 'R'}XXX`}`
}

export function driveClientErrors(draft: DriveClientDraft, types: DriveCaseType[]): Partial<Record<keyof DriveClientDraft, string>> {
  const errors: Partial<Record<keyof DriveClientDraft, string>> = {}
  if (!draft.client_name.trim()) errors.client_name = '氏名を入力してください。'
  if (!normalizeKana(draft.client_name_kana)) errors.client_name_kana = 'フリガナを入力してください。'
  else if (!/^[\p{Script=Katakana}\p{M}ー・ \u3000]+$/u.test(normalizeKana(draft.client_name_kana))) errors.client_name_kana = 'フリガナはカタカナで入力してください。'
  if (!draft.client_address.trim()) errors.client_address = '住所を入力してください。'
  if (draft.client_address.trim() && !driveClientRegion(draft)) errors.client_region = 'フォルダーに表示する地域を入力してください。'
  if (!types.some(type => type.prefix === draft.case_prefix)) errors.case_prefix = '案件種別を選択してください。'
  if (draft.client_reference !== undefined && !new RegExp(`^${draft.case_prefix}[-‐－]?0*[1-9][0-9]{0,8}$`).test(draft.client_reference.trim().normalize('NFKC').toUpperCase())) errors.client_reference = '選択した案件種別の記号と1〜999999999の番号で入力してください。'
  return errors
}

