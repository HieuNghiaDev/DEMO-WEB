import type { DriveCaseType, DriveClientDraft } from './api'

export const emptyDriveClient: DriveClientDraft = { client_name: '', client_name_kana: '', client_address: '', case_prefix: '' }
export const normalizeKana = (value: string) => value.normalize('NFKC').replace(/[ぁ-ゖ]/g, char => String.fromCharCode(char.charCodeAt(0) + 0x60)).trim()

export function driveClientErrors(draft: DriveClientDraft, types: DriveCaseType[]): Partial<Record<keyof DriveClientDraft, string>> {
  const errors: Partial<Record<keyof DriveClientDraft, string>> = {}
  if (!draft.client_name.trim()) errors.client_name = '氏名を入力してください。'
  if (!normalizeKana(draft.client_name_kana)) errors.client_name_kana = 'フリガナを入力してください。'
  else if (!/^[\p{Script=Katakana}\p{M}ー・ \u3000]+$/u.test(normalizeKana(draft.client_name_kana))) errors.client_name_kana = 'フリガナはカタカナで入力してください。'
  if (!draft.client_address.trim()) errors.client_address = '住所を入力してください。'
  if (!types.some(type => type.prefix === draft.case_prefix)) errors.case_prefix = '案件種別を選択してください。'
  return errors
}

