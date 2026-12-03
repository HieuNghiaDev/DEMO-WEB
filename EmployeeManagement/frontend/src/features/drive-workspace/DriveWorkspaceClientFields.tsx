import type { DriveCaseType, DriveClientDraft } from './api'
import type { ReactNode } from 'react'

import { driveClientFolderPreview, driveClientRegion, normalizeKana } from './clientFields'

export default function DriveWorkspaceClientFields({ value, onChange, types, disabled, errors, reference, originalPrefix, referenceControl }: {
  value: DriveClientDraft; onChange: (draft: DriveClientDraft) => void; types: DriveCaseType[]; disabled: boolean
  errors: Partial<Record<keyof DriveClientDraft, string>>
  reference?: string
  originalPrefix?: string
  referenceControl?: ReactNode
}) {
  const isEditing = Boolean(reference)
  const categoryChanged = Boolean(isEditing && originalPrefix && value.case_prefix && value.case_prefix !== originalPrefix)
  const field = (key: keyof DriveClientDraft) => ({
    id: `drive-client-${key}`, disabled, value: value[key] ?? '', required: key !== 'client_region',
    'aria-labelledby': `drive-client-${key}-label`,
    'aria-invalid': errors[key] ? true : undefined,
    'aria-describedby': errors[key] ? `drive-client-${key}-error` : undefined,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => onChange({...value, [key]: event.target.value}),
  })
  const error = (key: keyof DriveClientDraft) => errors[key] && <small id={`drive-client-${key}-error`} className="drive-v2-field-error">{errors[key]}</small>
  const previewName = isEditing && !categoryChanged
    ? driveClientFolderPreview(value, types).replace(/・[^・]+$/, `・${reference}`)
    : driveClientFolderPreview(value, types)
  return <>
    <div className="drive-v2-client-grid">
      <label className="drive-v2-field"><span id="drive-client-client_name-label" className="drive-v2-field-label">氏名 <small>必須</small></span>
        <input {...field('client_name')} autoFocus maxLength={80} autoComplete="off" placeholder="例：TRAN CHI CUONG" />{error('client_name')}
      </label>
      <label className="drive-v2-field"><span id="drive-client-client_name_kana-label" className="drive-v2-field-label">フリガナ（カタカナ） <small>必須</small></span>
        <input {...field('client_name_kana')} maxLength={80} autoComplete="off" placeholder="例：チャン チー クオン" onBlur={() => onChange({...value, client_name_kana: normalizeKana(value.client_name_kana)})} />{error('client_name_kana')}
      </label>
      <label className="drive-v2-field"><span id="drive-client-case_prefix-label" className="drive-v2-field-label">案件種別 <small>必須</small></span>
        <select {...field('case_prefix')} disabled={disabled}><option value="">種別を選択してください</option>{types.map(type => <option key={type.prefix} value={type.prefix}>{type.prefix}・{type.name}</option>)}</select>{error('case_prefix')}
      </label>
      {referenceControl ?? <label className="drive-v2-field"><span className="drive-v2-field-label">{isEditing && !categoryChanged ? '顧客コード' : '顧客コード（自動採番）'}</span>
        <input readOnly value={categoryChanged ? `${value.case_prefix}…（種別変更により自動再採番）` : (reference || (value.case_prefix ? `${value.case_prefix}…` : '種別を選択すると採番されます'))} />
        <small>{categoryChanged ? '案件種別を変更したため、新しい種別の顧客コードが保存時に自動採番されます。' : isEditing ? '同じ案件種別のまま保存すると、現在の顧客コードを維持します。' : '既存の番号を確認し、作成時に確定します。'}</small>
      </label>}
    </div>
    <label className="drive-v2-field"><span id="drive-client-client_address-label" className="drive-v2-field-label">住所 <small>必須</small></span>
      <input {...field('client_address')} maxLength={120} autoComplete="off" placeholder="例：大阪府大阪市北区…" />{error('client_address')}
    </label>
    <label className="drive-v2-field"><span id="drive-client-client_region-label" className="drive-v2-field-label">地域（フォルダー表示用）</span>
      <input {...field('client_region')} maxLength={40} placeholder={driveClientRegion({...value, client_region: ''}) || '例：大阪、東京、ベトナム'} />
      <small>住所の都道府県から自動設定します。海外などの場合は地域を入力してください。</small>{error('client_region')}
    </label>
    <div className="drive-v2-callout"><strong>{isEditing ? '更新後のフォルダー名' : '作成するフォルダー名'}</strong><p>{previewName}</p><small>フリガナ（地域・案件種別）・顧客コード。{value.client_reference || (isEditing && !categoryChanged) ? '' : 'XXXは自動採番です。'}基本情報はフォルダー内の「顧客基本情報.txt」にも自動保存され、Driveの説明欄は案件メモ専用になります。</small></div>
  </>
}
